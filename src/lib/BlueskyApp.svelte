<script>
  import { goto } from '$app/navigation';
  import { onDestroy, onMount, tick } from 'svelte';

  import { auth } from './auth.svelte.js';
  import FeedPost from './FeedPost.svelte';
  import LoginForm from './LoginForm.svelte';
  import UserProfileModal from './UserProfileModal.svelte';
  import {
    findRestoreTarget,
    getFeedEntryKey,
    getFeedItemKey,
    getFeedItemSortTime,
    processFeed,
    toggleLike as toggleLikeUtil,
  } from './utils.js';

  // --- Svelte State Management ---
  let rawPosts = $state([]);
  let displayItems = $derived(processFeed(rawPosts));
  let timelineCursor = $state(null);

  // UI State
  let isFetchingMore = $state(false);
  let isRestoringScroll = $state(true);
  let isSyncing = $state(false);
  let writesEnabled = false;
  let userInteracted = false;
  let lastPageSortTime = 0;
  let queuedSync = undefined;
  let timelineAbortController = null;

  // Profile view state
  let showProfile = $state(false);
  let profileHandle = $state('');

  // --- Constants ---
  const LAST_VIEWED_POST_TIMESTAMP_KEY = 'blueskyLastViewedPostTimestamp';
  const LAST_VIEWED_POST_URI_KEY = 'blueskyLastViewedPostUri';
  const CHECKPOINT_KEY = 'bsky_read_checkpoint';

  // Custom AT Protocol Collection for syncing
  // We use a specific NSID (Namespace ID) to store this app's data
  const SYNC_COLLECTION = 'app.bluesky.client.lastViewed';
  const SYNC_RKEY = 'self';

  // --- Lifecycle & Initialization ---
  onMount(async () => {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
      window.addEventListener('pagehide', flushPendingScrollSave);
    }

    try {
      await auth.init();
      if (auth.session) await initializeTimeline();
    } finally {
      isRestoringScroll = false;
      writesEnabled = userInteracted;
    }
  });

  onDestroy(() => {
    timelineAbortController?.abort();

    if (scrollSaveTimeout) clearTimeout(scrollSaveTimeout);
    if (remoteSyncTimeout) clearTimeout(remoteSyncTimeout);

    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', flushPendingScrollSave);
    }

    if (postObserver) {
      postObserver.disconnect();
      postObserver = null;
    }

    visiblePostElements.clear();
    observedPostElements.clear();
  });

  async function handleLoginSuccess() {
    isRestoringScroll = true;
    writesEnabled = false;
    userInteracted = false;
    try {
      await initializeTimeline();
    } catch (error) {
      console.error('Error during login success handling:', error);
    } finally {
      isRestoringScroll = false;
      writesEnabled = userInteracted;
    }
  }

  async function initializeTimeline() {
    await fetchTimeline();
    await tick();
    ensurePostObserver();
    observeRenderedPosts();
    const local = readCheckpoint();
    const remote = await getRemoteCheckpoint();
    const checkpoint = remote && (!local || remote.savedAt > local.savedAt) ? remote : local;
    if (!userInteracted && checkpoint) {
      if (checkpoint === remote) localStorage.setItem(CHECKPOINT_KEY, JSON.stringify(remote));
      await restoreScrollPosition(checkpoint);
    }
  }

  function handleLogout() {
    timelineAbortController?.abort();
    auth.logout();
  }

  async function fetchTimeline() {
    if (isFetchingMore || !auth.session) return;
    isFetchingMore = true;
    timelineAbortController?.abort();
    timelineAbortController = new AbortController();

    try {
      const params = { limit: 30 };
      if (timelineCursor) {
        params.cursor = timelineCursor;
      }

      const response = await auth.agent.getTimeline(params, { signal: timelineAbortController.signal });
      lastPageSortTime =
        [...response.data.feed]
          .reverse()
          .map(getFeedItemSortTime)
          .find((time) => time > 0) || 0;
      if (response.data.feed.length > 0) {
        const newPosts = response.data.feed.filter((item) => {
          if (!item.post) return false;
          if (!item.post.record.reply) return true;
          const parentAuthorDid = item.reply?.parent?.author?.did;
          if (parentAuthorDid !== null && parentAuthorDid !== undefined) {
            return item.post.author.did === parentAuthorDid;
          }
          return false;
        });

        rawPosts.push(...newPosts);
        timelineCursor = response.data.cursor;
      } else {
        timelineCursor = null;
      }
    } catch (error) {
      if (error?.name === 'AbortError' || timelineAbortController?.signal.aborted) return;
      const status = error?.response?.status || error?.status;
      console.error('Failed to fetch timeline:', { error, status, timelineCursor });
      if (status === 401) {
        auth.logout();
      }
    } finally {
      isFetchingMore = false;
    }
  }

  function flushPendingScrollSave() {
    if (scrollSaveTimeout) {
      clearTimeout(scrollSaveTimeout);
      scrollSaveTimeout = undefined;
    }
    if (writesEnabled && !isRestoringScroll) saveLocalScrollPosition();
  }

  function handleVisibilityChange() {
    if (document.visibilityState === 'hidden') {
      flushPendingScrollSave();
    }
  }

  $effect(() => {
    if (!auth.session || !displayItems.length) return;

    tick().then(() => {
      ensurePostObserver();
      observeRenderedPosts();
      updateCurrentVisiblePostUri(true);
    });
  });

  // --- Scroll & Sync Handling ---
  let scrollSaveTimeout; // For local storage (fast)
  let remoteSyncTimeout; // For remote repo sync (slow/debounced)
  let currentVisiblePostUri = $state(null);
  let postObserver = null;
  const observedPostElements = new Set();
  const visiblePostElements = new Set();

  function getHeaderHeight() {
    const header = document.querySelector('header');
    return header ? header.offsetHeight : 0;
  }

  function getFirstVisiblePostUriByScan() {
    const headerHeight = getHeaderHeight();
    const firstVisiblePost = Array.from(document.querySelectorAll('main article[data-feed-key]')).find(
      (el) => el.getBoundingClientRect().bottom > headerHeight,
    );
    return firstVisiblePost?.dataset.feedKey || null;
  }

  function getCurrentPositionUri() {
    if (currentVisiblePostUri) return currentVisiblePostUri;
    const fallbackUri = getFirstVisiblePostUriByScan();
    currentVisiblePostUri = fallbackUri;
    return fallbackUri;
  }

  function updateCurrentVisiblePostUri(allowFallbackScan = false) {
    const headerHeight = getHeaderHeight();
    let closestElement = null;
    let closestTop = Number.POSITIVE_INFINITY;

    for (const el of Array.from(visiblePostElements)) {
      if (!el.isConnected) {
        postObserver?.unobserve(el);
        visiblePostElements.delete(el);
        observedPostElements.delete(el);
        continue;
      }

      const rect = el.getBoundingClientRect();
      if (rect.bottom <= headerHeight) continue;

      if (rect.top < closestTop) {
        closestTop = rect.top;
        closestElement = el;
      }
    }

    if (closestElement?.dataset.feedKey) {
      currentVisiblePostUri = closestElement.dataset.feedKey;
      return;
    }

    if (allowFallbackScan) {
      currentVisiblePostUri = getFirstVisiblePostUriByScan();
    }
  }

  function observeRenderedPosts() {
    if (!postObserver) return;

    const postElements = document.querySelectorAll('main article[data-feed-key]');
    postElements.forEach((el) => {
      if (!observedPostElements.has(el)) {
        postObserver.unobserve(el);
        observedPostElements.add(el);
        postObserver.observe(el);
      }
    });

    for (const el of Array.from(observedPostElements)) {
      if (!el.isConnected) {
        observedPostElements.delete(el);
        visiblePostElements.delete(el);
      }
    }
  }

  function ensurePostObserver() {
    if (typeof window === 'undefined' || postObserver || !('IntersectionObserver' in window)) return;

    const topOffset = getHeaderHeight() + 16;
    postObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && entry.intersectionRatio > 0) {
            visiblePostElements.add(entry.target);
          } else {
            visiblePostElements.delete(entry.target);
          }
        });
        updateCurrentVisiblePostUri(true);
      },
      {
        root: null,
        rootMargin: `-${topOffset}px 0px 0px 0px`,
        threshold: [0, 0.1, 0.25, 0.5, 0.75, 1],
      },
    );

    observeRenderedPosts();
    updateCurrentVisiblePostUri(true);
  }

  function handleScroll() {
    if (isRestoringScroll || !writesEnabled) return;
    // 1. Infinite Scroll Check
    if (window.innerHeight + window.scrollY >= document.documentElement.offsetHeight - 500) {
      if (!isFetchingMore && timelineCursor) {
        fetchTimeline();
      }
    }

    // 2. Save to Local Storage (Fast, 250ms debounce)
    if (scrollSaveTimeout) clearTimeout(scrollSaveTimeout);
    scrollSaveTimeout = setTimeout(saveLocalScrollPosition, 250);

    // 3. Sync to Remote Repo (Slow, 3s debounce OR immediate if top)
    const isAtTop = window.scrollY < 50;

    if (remoteSyncTimeout) clearTimeout(remoteSyncTimeout);

    remoteSyncTimeout = setTimeout(
      () => {
        const checkpoint = saveLocalScrollPosition();
        if (checkpoint) syncToRepo(checkpoint);
      },
      isAtTop ? 0 : 3000,
    );
  }

  function handleUserScrollIntent(event) {
    if (event.type === 'keydown' && !['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) return;
    if (event.type === 'keydown' && (event.target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName)))
      return;
    userInteracted = true;
    if (!isRestoringScroll) writesEnabled = true;
  }

  function getRenderedItems() {
    return displayItems.flatMap((entry) => (entry.type === 'threadGroup' ? entry.items.filter((item) => !item.isContext) : [entry.item]));
  }

  function saveLocalScrollPosition() {
    if (isRestoringScroll || !writesEnabled) return null;
    currentVisiblePostUri = getFirstVisiblePostUriByScan() || currentVisiblePostUri;
    const items = getRenderedItems();
    const index = items.findIndex((item) => getFeedItemKey(item) === getCurrentPositionUri());
    if (index < 0 && window.scrollY >= 50) return null;
    const anchors =
      index < 0
        ? []
        : items.slice(index, index + 8).map((item) => ({
            key: getFeedItemKey(item),
            sortAt: getFeedItemSortTime(item),
          }));
    const checkpoint = {
      anchors,
      uri: index < 0 ? null : items[index].post.uri,
      targetSortAt: anchors[0]?.sortAt || 0,
      savedAt: Date.now(),
      atTop: index < 0 && window.scrollY < 50,
    };
    localStorage.setItem(CHECKPOINT_KEY, JSON.stringify(checkpoint));
    if (index >= 0) {
      localStorage.setItem(LAST_VIEWED_POST_URI_KEY, items[index].post.uri);
      localStorage.setItem(LAST_VIEWED_POST_TIMESTAMP_KEY, String(checkpoint.targetSortAt));
    }
    return checkpoint;
  }

  async function syncToRepo(checkpoint) {
    if (!auth.session || isRestoringScroll || !writesEnabled) return;
    if (isSyncing) {
      queuedSync = checkpoint;
      return;
    }
    try {
      isSyncing = true;
      await auth.agent.com.atproto.repo.putRecord({
        repo: auth.session.did,
        collection: SYNC_COLLECTION,
        rkey: SYNC_RKEY,
        validate: false,
        record: {
          $type: SYNC_COLLECTION,
          lastViewedUri: checkpoint.uri,
          lastViewedAt: new Date(checkpoint.savedAt).toISOString(),
          postTimestamp: checkpoint.targetSortAt,
          checkpoint,
          device: 'web-client',
        },
      });
    } catch (e) {
      console.warn('Failed to sync to repo (rate limit or permission):', e);
    } finally {
      isSyncing = false;
      if (queuedSync) {
        const next = queuedSync;
        queuedSync = undefined;
        syncToRepo(next);
      }
    }
  }

  function readCheckpoint() {
    try {
      const checkpoint = JSON.parse(localStorage.getItem(CHECKPOINT_KEY));
      if (checkpoint && Array.isArray(checkpoint.anchors) && Number.isFinite(checkpoint.savedAt)) return checkpoint;
    } catch {
      // Fall back to the legacy position.
    }
    const uri = localStorage.getItem(LAST_VIEWED_POST_URI_KEY);
    const timestamp = Number(localStorage.getItem(LAST_VIEWED_POST_TIMESTAMP_KEY));
    if (!uri && !timestamp) return null;
    return { anchors: uri ? [{ key: uri }] : [], targetSortAt: timestamp, savedAt: 0, legacy: true };
  }

  async function getRemoteCheckpoint() {
    try {
      const { data } = await auth.agent.com.atproto.repo.getRecord({
        repo: auth.session.did,
        collection: SYNC_COLLECTION,
        rkey: SYNC_RKEY,
      });

      const value = data?.value;
      if (!value) return null;
      const checkpoint = value.checkpoint;
      if (checkpoint && Array.isArray(checkpoint.anchors) && Number.isFinite(checkpoint.savedAt)) return checkpoint;
      const savedAt = Date.parse(value.lastViewedAt);
      if (!Number.isFinite(savedAt)) return null;
      return {
        anchors: value.lastViewedUri ? [{ key: value.lastViewedUri }] : [],
        targetSortAt: Number(value.postTimestamp) || 0,
        savedAt,
        atTop: !value.lastViewedUri,
        legacy: true,
      };
    } catch (e) {
      if (e.status !== 404) console.warn('Could not fetch remote scroll position:', e);
      return null;
    }
  }

  async function restoreScrollPosition(checkpoint) {
    if (checkpoint.atTop && !checkpoint.anchors?.length && !checkpoint.targetSortAt) {
      window.scrollTo(0, 0);
      return;
    }
    try {
      for (let attempts = 0; attempts <= 10 && !userInteracted; attempts++) {
        await tick();
        const items = getRenderedItems();
        const exhausted = !timelineCursor || attempts === 10;
        const crossedFloor = !checkpoint.legacy && lastPageSortTime > 0 && lastPageSortTime <= checkpoint.targetSortAt;
        const match = findRestoreTarget(items, checkpoint, crossedFloor || exhausted);
        if (match) {
          const key = getFeedItemKey(items[match.index]);
          const element = Array.from(document.querySelectorAll('main article[data-feed-key]')).find((el) => el.dataset.feedKey === key);
          if (element) {
            scrollToElement(element);
            currentVisiblePostUri = key;
          }
          return;
        }
        if (exhausted || crossedFloor) break;
        await fetchTimeline();
      }
    } catch (error) {
      console.error('Error restoring scroll position:', error);
    }
  }

  function scrollToElement(element) {
    const header = document.querySelector('header');
    const headerHeight = header ? header.offsetHeight : 0;
    element.scrollIntoView({ behavior: 'auto', block: 'start' });
    if (headerHeight > 0) {
      window.scrollBy(0, -headerHeight - 16);
    }
  }

  function showUserProfile(userHandle) {
    profileHandle = userHandle;
    showProfile = true;
  }
  function closeProfile() {
    showProfile = false;
    profileHandle = '';
  }

  async function toggleLike({ item }) {
    if (!auth.session) return;
    const post = item.post;

    try {
      await toggleLikeUtil(auth.agent, post, (uri, changes) => {
        for (const entry of rawPosts) {
          for (const target of [entry.post, entry.reply?.root, entry.reply?.parent]) {
            if (target?.uri === uri) Object.assign(target, changes);
          }
        }
      });
    } catch {
      // Error is logged in utility
    }
  }

  function openThread(post) {
    const encodedUri = encodeURIComponent(post.post.uri);
    goto(`/thread/${encodedUri}`);
  }
</script>

<svelte:window
  onscroll={handleScroll}
  onwheel={handleUserScrollIntent}
  ontouchmove={handleUserScrollIntent}
  onkeydown={handleUserScrollIntent}
/>

{#if isRestoringScroll}
  <div class="fixed right-4 bottom-4 z-20 flex items-center space-x-2 rounded-lg bg-gray-700 px-4 py-2 text-white shadow-lg">
    <div class="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
    <span>Restoring position...</span>
  </div>
{/if}

{#if isSyncing}
  <div class="fixed bottom-4 left-4 z-20 text-xs text-gray-500">Saving position...</div>
{/if}

<UserProfileModal open={showProfile} handle={profileHandle} agent={auth.agent} session={auth.session} onClose={closeProfile} />

<div class="mx-auto max-w-2xl font-sans">
  {#if auth.isLoading && !auth.session}
    <div class="flex min-h-screen items-center justify-center">
      <div class="h-10 w-10 animate-spin rounded-full border-4 border-blue-400 border-t-transparent"></div>
    </div>
  {:else if auth.session}
    <div>
      <header class="bg-opacity-80 sticky top-0 z-20 border-b border-gray-700 bg-gray-900 backdrop-blur-md">
        <div class="flex items-center justify-between p-4">
          <h1 class="text-xl font-bold text-blue-400">{auth.session.handle ? `${auth.session.handle}'s feed` : 'Your Feed'}</h1>
          <button
            onclick={handleLogout}
            type="button"
            class="rounded-md bg-red-600 px-4 py-2 text-sm font-bold text-white transition duration-150 ease-in-out hover:bg-red-700"
          >
            Logout
          </button>
        </div>
      </header>

      <main>
        {#each displayItems as entry (getFeedEntryKey(entry))}
          {#if entry.type === 'threadGroup'}
            <div class="border-b border-gray-700 bg-gray-800/30">
              {#each entry.items as item, index (item.post.uri)}
                {#if index === entry.gapIndex}
                  <button
                    onclick={() => openThread(entry.items[entry.items.length - 1])}
                    type="button"
                    class="relative block flex w-full cursor-pointer items-center py-2 pl-16 text-left text-sm font-semibold text-blue-400 transition-colors hover:bg-gray-800"
                  >
                    <div class="absolute top-0 bottom-0 left-[39px] h-full w-0.5 bg-gray-600"></div>
                    <span class="ml-2">Show full thread</span>
                  </button>
                {/if}

                <FeedPost
                  {item}
                  isThreadView={item.isContext}
                  connectUp={index > 0}
                  connectDown={index < entry.items.length - 1}
                  onlike={toggleLike}
                  onprofile={(e) => showUserProfile(e.handle)}
                />
              {/each}
            </div>
          {:else}
            <FeedPost item={entry.item} onlike={toggleLike} onprofile={(e) => showUserProfile(e.handle)} />
          {/if}
        {/each}
      </main>

      {#if isFetchingMore}
        <div class="flex items-center justify-center py-8">
          <div class="h-8 w-8 animate-spin rounded-full border-4 border-blue-400 border-t-transparent"></div>
        </div>
      {/if}

      {#if !timelineCursor && displayItems.length > 0 && !isFetchingMore}
        <p class="py-8 text-center text-gray-500">End of feed.</p>
      {/if}
    </div>
  {:else}
    <LoginForm onLoginSuccess={handleLoginSuccess} />
  {/if}
</div>

<style>
  :global(body) {
    background-color: #1a202c;
    color: #e2e8f0;
  }
  ::-webkit-scrollbar {
    width: 8px;
  }
  ::-webkit-scrollbar-track {
    background: #1a202c;
  }
  ::-webkit-scrollbar-thumb {
    background: #4a5568;
    border-radius: 4px;
  }
  ::-webkit-scrollbar-thumb:hover {
    background: #718096;
  }
</style>

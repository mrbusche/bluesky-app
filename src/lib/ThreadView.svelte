<script>
  import { onMount } from 'svelte';
  import { fade, fly } from 'svelte/transition';

  import { flattenThread, getFeedItemKey } from '#lib/utils';

  import SafeFeedPost from './SafeFeedPost.svelte';

  const { startPost, agent, onClose, onLike, onProfile } = $props();

  let threadPosts = $state([]);
  let loading = $state(true);
  let error = $state('');
  const container = $state();

  // Swipe detection
  let touchStartX = $state(0);
  let touchStartY = $state(0);

  onMount(() => {
    document.body.style.overflow = 'hidden';
    const abortController = new AbortController();

    const loadThread = async () => {
      try {
        const { data } = await agent.getPostThread({ uri: startPost.post.uri }, { signal: abortController.signal });
        if (data.thread) {
          threadPosts = flattenThread(data.thread);
        }
      } catch (e) {
        if (e?.name === 'AbortError' || abortController.signal.aborted) return;
        console.error('Failed to load thread', e);
        error = 'Could not load full thread.';
        threadPosts = [startPost];
      } finally {
        loading = false;
      }
    };

    loadThread();

    return () => {
      abortController.abort();
      document.body.style.overflow = '';
    };
  });

  function handleTouchStart(e) {
    touchStartX = e.changedTouches[0].screenX;
    touchStartY = e.changedTouches[0].screenY;
  }

  function handleTouchEnd(e) {
    const touchEndX = e.changedTouches[0].screenX;
    const touchEndY = e.changedTouches[0].screenY;
    const xDiff = touchEndX - touchStartX;
    const yDiff = Math.abs(touchEndY - touchStartY);

    // Swipe right (min 75px) and mostly horizontal
    if (xDiff > 75 && yDiff < 100) {
      onClose();
    }
  }
</script>

<div
  class="fixed inset-0 z-50 overflow-y-auto bg-gray-900"
  transition:fly={{ x: 500, duration: 300, opacity: 1 }}
  ontouchstart={handleTouchStart}
  ontouchend={handleTouchEnd}
  bind:this={container}
>
  <header class="sticky top-0 z-10 flex items-center space-x-4 border-b border-gray-700 bg-gray-900 p-4">
    <button onclick={onClose} type="button" class="flex items-center font-bold text-blue-400">
      <span class="mr-1 text-xl">&larr;</span> Back
    </button>
    <h2 class="text-xl font-bold text-white">Thread</h2>
  </header>

  <div class="mx-auto min-h-screen max-w-2xl pb-20">
    {#if loading}
      <div class="flex justify-center py-8">
        <div class="h-8 w-8 animate-spin rounded-full border-4 border-blue-400 border-t-transparent"></div>
      </div>
    {:else if error}
      <div class="p-4 text-center text-red-400">{error}</div>
    {:else}
      {#each threadPosts as item (getFeedItemKey(item))}
        <SafeFeedPost {item} isThreadView={true} onlike={onLike} onprofile={(e) => onProfile(e.handle)} />
        {#if item !== threadPosts[threadPosts.length - 1]}
          <div class="mx-auto my-0 h-4 w-0.5 bg-gray-700"></div>
        {/if}
      {/each}
    {/if}
  </div>
</div>

<script>
  import EmbedRenderer from './EmbedRenderer.svelte';
  import FeedPost from './FeedPost.svelte';
  import { formatPostDate, getFeedItemKey, renderTextWithLinks, sharePost } from './utils.js';

  const { item, isThreadView = false, connectUp = false, connectDown = false, onlike, onprofile } = $props();

  const isSelfThread = $derived(!isThreadView && item.post.record.reply && item.reply?.parent?.author?.did === item.post.author.did);
  const rootPost = $derived(item.reply?.root);
  const showRoot = $derived(isSelfThread && rootPost?.$type === 'app.bsky.feed.defs#postView' && !connectUp);
  const effectiveConnectUp = $derived(connectUp || showRoot);
  let shareStatus = $state('');

  function handleLike() {
    onlike?.({ item });
  }

  function handleProfileClick(handle) {
    onprofile?.({ handle });
  }

  function handleMentionClick(e) {
    const target = e.target;
    if (target.dataset.mentionDid) {
      const mentionText = target.textContent;
      const handle = mentionText.startsWith('@') ? mentionText.slice(1) : mentionText;
      handleProfileClick(handle);
      e.preventDefault();
      e.stopPropagation();
    }
  }

  async function handleShare() {
    const result = await sharePost(item.post);
    if (result.success && result.method === 'clipboard') {
      // If we used clipboard, show feedback
      shareStatus = 'copied';
      setTimeout(() => {
        shareStatus = '';
      }, 2000);
    }
  }
</script>

{#if showRoot}
  <FeedPost item={{ post: rootPost }} isThreadView={true} connectDown={true} {onlike} {onprofile} />
{/if}

<article
  class="flex space-x-4 border-b border-gray-700 p-4 {isThreadView ? 'bg-gray-900' : ''} relative"
  id={item.post.uri}
  data-feed-key={isThreadView ? undefined : getFeedItemKey(item)}
>
  <div class="relative flex flex-shrink-0 flex-col items-center self-stretch" style="width: 48px;">
    {#if effectiveConnectUp}
      <div class="absolute top-[-16px] left-1/2 h-[16px] w-0.5 -translate-x-1/2 bg-gray-600"></div>
    {/if}

    <button
      type="button"
      class="relative z-10 h-12 w-12 cursor-pointer rounded-full border-none bg-gray-600 p-0"
      onclick={(e) => {
        e.stopPropagation();
        handleProfileClick(item.post.author.handle);
      }}
      aria-label={`View profile of ${item.post.author.displayName}`}
    >
      <img
        src={item.post.author.avatar || 'https://placehold.co/48x48/1a202c/ffffff?text=?'}
        alt={item.post.author.displayName}
        class="h-full w-full rounded-full"
      />
    </button>

    {#if connectDown}
      <div class="absolute top-[48px] bottom-[-16px] left-1/2 w-0.5 -translate-x-1/2 bg-gray-600"></div>
    {/if}
  </div>

  <div class="flex-1 overflow-hidden">
    {#if item.reason && item.reason.$type === 'app.bsky.feed.defs#reasonRepost'}
      <div class="mb-2 flex items-center space-x-2 text-sm text-gray-400">
        <span>🔁</span>
        <span>Reposted by</span>
        <span class="font-semibold text-gray-300">{item.reason.by.displayName || item.reason.by.handle}</span>
      </div>
    {/if}

    {#if isSelfThread && !showRoot}
      <div class="mb-2 flex items-center space-x-2 text-sm text-gray-400">
        <span>🧵</span>
        <span>Thread</span>
      </div>
    {/if}

    <div class="flex items-center justify-between text-gray-400">
      <div class="flex items-center space-x-2 overflow-hidden">
        <button
          onclick={(e) => {
            e.stopPropagation();
            handleProfileClick(item.post.author.handle);
          }}
          type="button"
          class="cursor-pointer truncate font-bold text-white hover:underline"
          aria-label={`View profile of ${item.post.author.displayName || item.post.author.handle}`}
        >
          {item.post.author.displayName || item.post.author.handle}
        </button>
        <button
          onclick={(e) => {
            e.stopPropagation();
            handleProfileClick(item.post.author.handle);
          }}
          type="button"
          class="hidden cursor-pointer truncate text-sm hover:underline sm:inline"
          aria-label={`View profile @${item.post.author.handle}`}
        >
          @{item.post.author.handle}
        </button>
        <span class="flex-shrink-0 text-gray-500">&middot;</span>
        <span class="flex-shrink-0 text-sm text-gray-500">{formatPostDate(item.post.record.createdAt)}</span>
      </div>

      <div class="ml-2 flex flex-shrink-0 items-center space-x-2">
        <button
          onclick={(e) => {
            e.stopPropagation();
            handleShare();
          }}
          type="button"
          class="relative flex items-center space-x-1 transition-colors hover:text-blue-400"
          aria-label="Share post"
          title={shareStatus === 'copied' ? 'Copied to clipboard!' : 'Share post'}
        >
          <span class="text-lg">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-share" viewBox="0 0 16 16">
              <title>Share post</title>
              <path
                d="M13.5 1a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M11 2.5a2.5 2.5 0 1 1 .603 1.628l-6.718 3.12a2.5 2.5 0 0 1 0 1.504l6.718 3.12a2.5 2.5 0 1 1-.488.876l-6.718-3.12a2.5 2.5 0 1 1 0-3.256l6.718-3.12A2.5 2.5 0 0 1 11 2.5m-8.5 4a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3m11 5.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3"
              />
            </svg>
          </span>
          {#if shareStatus === 'copied'}
            <span class="absolute -bottom-5 left-0 text-xs whitespace-nowrap text-blue-400" role="status" aria-live="polite">Copied!</span>
          {/if}
        </button>
        <button
          onclick={(e) => {
            e.stopPropagation();
            handleLike();
          }}
          type="button"
          class="flex items-center space-x-1 transition-colors hover:text-red-400"
          aria-label={item.post.viewer?.like ? 'Unlike post' : 'Like post'}
        >
          <span class="text-lg">{item.post.viewer?.like ? '❤️' : '🤍'}</span>
          {#if item.post.likeCount > 0}
            <span class="text-sm">{item.post.likeCount}</span>
          {/if}
        </button>
      </div>
    </div>

    <div
      class="mt-1 break-words whitespace-pre-wrap text-white"
      onclick={handleMentionClick}
      onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && handleMentionClick(e)}
      role="button"
      tabindex="0"
    >
      {@html renderTextWithLinks(item.post.record.text, item.post.record.facets)}
    </div>

    {#if item.post.embed}
      <EmbedRenderer embed={item.post.embed} className="mt-3" clickableImages={true} showUserProfile={handleProfileClick} />
    {/if}
  </div>
</article>

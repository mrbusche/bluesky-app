<script>
  import FeedPost from './FeedPost.svelte';
  import { getFeedItemKey } from './utils.js';

  const { item, isThreadView = false, connectUp = false, connectDown = false, onlike, onprofile } = $props();
</script>

<article
  class="relative flex space-x-4 border-b border-gray-700 p-4 {isThreadView ? 'bg-gray-900' : ''}"
  id={item?.post?.uri}
  data-feed-key={isThreadView ? undefined : getFeedItemKey(item)}
>
  <svelte:boundary onerror={(error) => console.error('Failed to render post:', error)}>
    <FeedPost {item} {isThreadView} {connectUp} {connectDown} {onlike} {onprofile} />

    {#snippet failed(_error, reset)}
      <div role="alert" class="text-sm text-gray-300">
        This post could not be displayed.
        <button type="button" class="text-blue-400 underline" onclick={reset}>Try again</button>
      </div>
    {/snippet}
  </svelte:boundary>
</article>

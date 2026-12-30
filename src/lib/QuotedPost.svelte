<script>
  import Image from './Image.svelte';
  import RichText from './RichText.svelte';

  // Props
  const { quotedPost = null, className = '', showUserProfile = null, children } = $props();
</script>

{#if quotedPost}
  <div class={`rounded-lg border border-gray-600 p-3 ${className}`}>
    <div class="flex items-center space-x-2 text-sm text-gray-400">
      <Image
        src={quotedPost.author?.avatar || 'https://placehold.co/24x24/1a202c/ffffff?text=?'}
        class="h-6 w-6 rounded-full bg-gray-600"
        alt={quotedPost.author?.displayName || quotedPost.author?.handle}
      />
      <span class="font-bold text-white">{quotedPost.author?.displayName || quotedPost.author?.handle}</span>
      <span class="truncate">@{quotedPost.author?.handle}</span>
    </div>
    <div class="mt-2 text-sm break-words whitespace-pre-wrap text-white">
      <RichText text={quotedPost.value?.text} facets={quotedPost.value?.facets} onprofile={showUserProfile} />
    </div>

    {#if quotedPost.embeds && quotedPost.embeds.length > 0}
      {@render children?.({ embeds: quotedPost.embeds })}
    {/if}
  </div>
{/if}

<script>
  import { richTextSegments } from './utils.js';

  const { text = '', facets = [], onprofile } = $props();
  const segments = $derived(richTextSegments(text, facets));
</script>

{#each segments as segment}
  {#if segment.href}
    <a href={segment.href} target="_blank" rel="noopener noreferrer" class="text-blue-400 hover:underline">{segment.text}</a>
  {:else if segment.did && onprofile}
    <button
      type="button"
      class="cursor-pointer text-blue-400 hover:underline"
      onclick={(event) => {
        event.stopPropagation();
        onprofile(segment.did);
      }}
    >
      {segment.text}
    </button>
  {:else}
    {segment.text}
  {/if}
{/each}

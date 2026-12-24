<script>
  import { onMount } from 'svelte';

  import { createVideoPlayback } from './videoPlayback.js';

  const {
    playlist,
    poster = '',
    controls = true,
    preload = 'metadata',
    playsinline = true,
    muted = false,
    autoplay = false,
    aspectRatio,
    ...rest
  } = $props();

  let videoEl;
  let failed = $state(false);
  let player;

  onMount(() => {
    if (!videoEl || !playlist) return;
    player = createVideoPlayback(videoEl, { playlist, autoplay, onError: () => (failed = true) });
    return () => player.destroy();
  });

  function retry() {
    failed = false;
    player.retry();
  }
</script>

<video
  bind:this={videoEl}
  {controls}
  {preload}
  {poster}
  {playsinline}
  {muted}
  {autoplay}
  {...rest}
  class="h-auto w-full rounded-lg border border-gray-600"
  style:aspect-ratio={aspectRatio?.width > 0 && aspectRatio?.height > 0 ? `${aspectRatio.width} / ${aspectRatio.height}` : undefined}
>
  Your browser does not support the video tag.
</video>
{#if failed}
  <div role="alert" class="mt-2 text-sm">
    Video could not be loaded.
    <button type="button" class="underline" onclick={retry}>Retry</button>
  </div>
{/if}

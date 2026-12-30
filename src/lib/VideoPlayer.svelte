<script>
  import { createVideoPlayback } from './videoPlayback.js';

  const {
    playlist,
    poster = '',
    controls = true,
    preload = 'none',
    playsinline = true,
    muted = false,
    autoplay = false,
    aspectRatio,
    ...rest
  } = $props();

  let videoEl;
  let mediaContainer;
  let failed = $state(false);
  let started = $state(false);
  let posterInView = $state('');
  let player;

  $effect(() => {
    if (!videoEl || !playlist) return;
    player = createVideoPlayback(videoEl, { playlist, autoplay, onError: () => (failed = true) });
    return () => {
      player?.destroy();
      player = undefined;
    };
  });

  $effect(() => {
    if (!poster || !mediaContainer) return;
    if (!('IntersectionObserver' in window)) {
      posterInView = poster;
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          posterInView = poster;
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(mediaContainer);
    return () => observer.disconnect();
  });

  function play() {
    started = true;
    player?.start();
    videoEl?.play().catch(() => {});
  }

  function retry() {
    failed = false;
    player.retry();
  }
</script>

<div bind:this={mediaContainer} class="relative">
  <video
    bind:this={videoEl}
    {controls}
    {preload}
    poster={posterInView}
    {playsinline}
    {muted}
    {autoplay}
    {...rest}
    onplay={() => (started = true)}
    class="h-auto w-full rounded-lg border border-gray-600"
    style:aspect-ratio={aspectRatio?.width > 0 && aspectRatio?.height > 0 ? `${aspectRatio.width} / ${aspectRatio.height}` : undefined}
  >
    Your browser does not support the video tag.
  </video>
  {#if controls === false && !started && !failed}
    <button
      type="button"
      class="absolute inset-0 flex h-full w-full items-center justify-center border-0 bg-transparent"
      aria-label="Play video"
      onclick={play}
    >
      <span class="flex h-14 w-14 items-center justify-center rounded-full bg-black/75 text-2xl text-white" aria-hidden="true">▶</span>
    </button>
  {/if}
</div>
{#if failed}
  <div role="alert" class="mt-2 text-sm">
    Video could not be loaded.
    <button type="button" class="underline" onclick={retry}>Retry</button>
  </div>
{/if}

export function createVideoPlayback(video, { playlist, autoplay, onError }) {
  let generation = 0;
  let destroyed = false;
  let initialized = false;
  let started = false;
  let visible = !('IntersectionObserver' in window);
  let hls;
  let native = false;
  let loading = false;
  let manifestReady = false;
  let pendingRecovery;
  let recoveries = 0;
  let resumeTime = 0;
  let failed = false;
  const observers = [];

  function fail() {
    failed = true;
    pendingRecovery = undefined;
    loading = false;
    hls?.stopLoad();
    video.pause();
    onError();
  }

  function updatePlayback() {
    if (failed || !initialized) return;
    if (!visible) {
      if (!video.paused) video.pause();
      if (hls && loading) {
        hls.stopLoad();
        loading = false;
      }
      if (native && video.hasAttribute('src')) {
        resumeTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
        video.removeAttribute('src');
        video.load();
      }
      return;
    }

    if (native && !video.hasAttribute('src')) {
      if (visible) video.src = playlist;
    } else if (hls && (started || autoplay)) {
      if (pendingRecovery === 'manifest') {
        pendingRecovery = undefined;
        hls.loadSource(playlist);
        if (failed) return;
      }
      if (pendingRecovery === 'media') {
        pendingRecovery = undefined;
        hls.recoverMediaError();
      }
      if (!loading) {
        loading = true;
        pendingRecovery = undefined;
        hls.startLoad();
      }
    }
    if (autoplay && video.paused) video.play().catch(() => {});
  }

  function initialize() {
    if (initialized || failed || destroyed) return;
    initialized = true;
    const currentGeneration = ++generation;
    import('hls.js')
      .then(({ default: Hls }) => {
        if (currentGeneration !== generation) return;
        if (Hls.isSupported()) {
          hls = new Hls({ enableWorker: true, lowLatencyMode: false, autoStartLoad: false });
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            manifestReady = true;
          });
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (!data.fatal || failed) return;
            if (recoveries >= 2 || (data.type !== Hls.ErrorTypes.NETWORK_ERROR && data.type !== Hls.ErrorTypes.MEDIA_ERROR)) {
              fail();
              return;
            }
            recoveries += 1;
            loading = false;
            pendingRecovery = data.type === Hls.ErrorTypes.MEDIA_ERROR ? 'media' : manifestReady ? 'network' : 'manifest';
            updatePlayback();
          });
          hls.loadSource(playlist);
          hls.attachMedia(video);
        } else {
          native = true;
        }
        updatePlayback();
      })
      .catch(() => {
        if (currentGeneration === generation) fail();
      });
  }

  function retry() {
    generation += 1;
    hls?.destroy();
    hls = undefined;
    native = false;
    loading = false;
    manifestReady = false;
    initialized = false;
    recoveries = 0;
    pendingRecovery = undefined;
    video.removeAttribute('src');
    failed = false;
    initialize();
  }

  function onNativeError() {
    if (native && video.hasAttribute('src')) fail();
  }

  function start() {
    if (destroyed || failed) return;
    started = true;
    initialize();
    updatePlayback();
  }

  function onPlay() {
    start();
  }

  function onPause() {
    if (failed || destroyed) return;
    if (hls && loading) {
      hls.stopLoad();
      loading = false;
    }
  }

  function restoreTime() {
    if (native && resumeTime > 0) {
      video.currentTime = resumeTime;
      resumeTime = 0;
    }
  }

  video.addEventListener('error', onNativeError);
  video.addEventListener('loadedmetadata', restoreTime);
  video.addEventListener('play', onPlay);
  video.addEventListener('pause', onPause);

  if ('IntersectionObserver' in window) {
    observers.push(
      new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) initialize();
        },
        { rootMargin: '300px' },
      ),
    );
    observers.push(
      new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            visible = entry.isIntersecting;
            if (visible) initialize();
            updatePlayback();
          }
        },
        { threshold: 0.5 },
      ),
    );
    observers.forEach((observer) => observer.observe(video));
  } else {
    visible = true;
    initialize();
  }

  return {
    start,
    retry,
    destroy() {
      destroyed = true;
      generation += 1;
      observers.forEach((observer) => observer.disconnect());
      video.removeEventListener('error', onNativeError);
      video.removeEventListener('loadedmetadata', restoreTime);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      hls?.destroy();
    },
  };
}

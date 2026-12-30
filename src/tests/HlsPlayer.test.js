import { fireEvent, render, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import GifPlayer from '../lib/GifPlayer.svelte';
import VideoPlayer from '../lib/VideoPlayer.svelte';

const hlsMock = vi.hoisted(() => ({
  isSupported: vi.fn(),
  loadSource: vi.fn(),
  attachMedia: vi.fn(),
  destroy: vi.fn(),
  on: vi.fn(),
  startLoad: vi.fn(),
  stopLoad: vi.fn(),
  recoverMediaError: vi.fn(),
}));

vi.mock('hls.js', () => ({
  default: class {
    static Events = { ERROR: 'error', MANIFEST_PARSED: 'manifestParsed' };
    static ErrorTypes = { NETWORK_ERROR: 'networkError', MEDIA_ERROR: 'mediaError' };
    static isSupported() {
      return hlsMock.isSupported();
    }
    constructor() {
      return hlsMock;
    }
  },
}));

describe('VideoPlayer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ['VideoPlayer', VideoPlayer],
    ['GifPlayer', GifPlayer],
  ])('%s reserves the embed aspect ratio', (_name, Player) => {
    const { container } = render(Player, { props: { aspectRatio: { width: 16, height: 9 } } });
    expect(container.querySelector('video').style.aspectRatio).toBe('16 / 9');
  });

  it.each([
    ['VideoPlayer', VideoPlayer],
    ['GifPlayer', GifPlayer],
  ])('%s attaches HLS before playback and defers loading until play', async (_name, Player) => {
    hlsMock.isSupported.mockReturnValue(true);
    const { container, getByRole } = render(Player, {
      props: { playlist: 'https://example.com/video.m3u8' },
    });
    const video = container.querySelector('video');

    await waitFor(() => expect(hlsMock.attachMedia).toHaveBeenCalledWith(video));
    expect(hlsMock.loadSource).toHaveBeenCalledWith('https://example.com/video.m3u8');
    expect(hlsMock.startLoad).not.toHaveBeenCalled();

    if (Player === GifPlayer) {
      await fireEvent.click(getByRole('button', { name: 'Play video' }));
    } else {
      await fireEvent.play(video);
    }

    await waitFor(() => expect(hlsMock.startLoad).toHaveBeenCalled());
  });

  it('attaches a native video source before playback without preloading it', async () => {
    hlsMock.isSupported.mockReturnValue(false);
    const { container } = render(VideoPlayer, {
      props: { playlist: 'https://example.com/video.m3u8' },
    });
    const video = container.querySelector('video');

    await waitFor(() => expect(video.src).toBe('https://example.com/video.m3u8'));
    expect(video.getAttribute('preload')).toBe('none');
    await fireEvent.play(video);
  });

  it('stops and restarts HLS loading from visibility', async () => {
    const observers = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback, options) {
          this.callback = callback;
          this.options = options;
          this.observe = vi.fn();
          this.disconnect = vi.fn();
          observers.push(this);
        }
      },
    );
    hlsMock.isSupported.mockReturnValue(true);
    const { container } = render(VideoPlayer, { props: { playlist: 'https://example.com/video.m3u8' } });
    const video = container.querySelector('video');
    const visibilityObserver = observers.find((observer) => observer.options?.threshold === 0.5);

    await fireEvent.play(video);
    await waitFor(() => expect(hlsMock.attachMedia).toHaveBeenCalled());

    visibilityObserver.callback([{ isIntersecting: true }]);
    expect(hlsMock.startLoad).toHaveBeenCalled();
    visibilityObserver.callback([{ isIntersecting: false }]);
    expect(hlsMock.stopLoad).toHaveBeenCalled();
  });

  it('bounds fatal HLS recovery and retries on request', async () => {
    hlsMock.isSupported.mockReturnValue(true);
    const { container, getByRole, queryByRole } = render(VideoPlayer, {
      props: { playlist: 'https://example.com/video.m3u8' },
    });
    const video = container.querySelector('video');
    await fireEvent.play(video);
    await waitFor(() => expect(hlsMock.on).toHaveBeenCalled());

    const onError = hlsMock.on.mock.calls.find(([event]) => event === 'error')[1];
    onError('error', { fatal: true, type: 'networkError' });
    onError('error', { fatal: true, type: 'mediaError' });
    onError('error', { fatal: true, type: 'networkError' });
    await waitFor(() => expect(getByRole('alert')).toBeTruthy());

    await fireEvent.click(getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(hlsMock.attachMedia).toHaveBeenCalledTimes(2));
    expect(queryByRole('alert')).toBeNull();
  });

  it('sets preload to none and renders a play control for GIF videos', () => {
    const { container, getByRole } = render(GifPlayer, {
      props: { playlist: 'https://example.com/video.m3u8', poster: 'https://example.com/poster.jpg' },
    });
    const video = container.querySelector('video');

    expect(video.getAttribute('preload')).toBe('none');
    expect(video.hasAttribute('autoplay')).toBe(false);
    expect(getByRole('button', { name: 'Play video' })).toBeTruthy();
  });
});

import { fireEvent, render, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import GifPlayer from './GifPlayer.svelte';
import VideoPlayer from './VideoPlayer.svelte';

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
  ])('%s uses HLS.js when supported', async (_name, Player) => {
    hlsMock.isSupported.mockReturnValue(true);

    const playlist = 'https://example.com/video.m3u8';
    const { container } = render(Player, { props: { playlist } });
    const video = container.querySelector('video');

    await waitFor(() => expect(hlsMock.attachMedia).toHaveBeenCalledWith(video));
    expect(hlsMock.loadSource).toHaveBeenCalledWith(playlist);
    expect(video.src).not.toBe(playlist);
  });

  it.each([
    ['VideoPlayer', VideoPlayer],
    ['GifPlayer', GifPlayer],
  ])('%s falls back to native src when HLS.js is unsupported', async (_name, Player) => {
    hlsMock.isSupported.mockReturnValue(false);

    const playlist = 'https://example.com/video.m3u8';
    const { container } = render(Player, { props: { playlist } });
    const video = container.querySelector('video');

    await waitFor(() => expect(video.src).toBe(playlist));
  });

  it.each([
    ['VideoPlayer', VideoPlayer],
    ['GifPlayer', GifPlayer],
  ])('%s loads near the viewport and stops buffering offscreen', async (_name, Player) => {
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
    const { unmount } = render(Player, { props: { playlist: 'https://example.com/video.m3u8' } });

    expect(hlsMock.loadSource).not.toHaveBeenCalled();
    expect(observers[0].options.rootMargin).toBe('300px');
    observers[0].callback([{ isIntersecting: true }]);
    await waitFor(() => expect(hlsMock.attachMedia).toHaveBeenCalled());
    expect(hlsMock.startLoad).not.toHaveBeenCalled();

    observers[1].callback([{ isIntersecting: true }]);
    expect(hlsMock.startLoad).toHaveBeenCalledTimes(1);
    observers[1].callback([{ isIntersecting: false }]);
    expect(hlsMock.stopLoad).toHaveBeenCalledTimes(1);
    observers[1].callback([{ isIntersecting: true }]);
    expect(hlsMock.startLoad).toHaveBeenCalledTimes(2);
    unmount();
    expect(hlsMock.destroy).toHaveBeenCalled();
    expect(observers.every((observer) => observer.disconnect.mock.calls.length === 1)).toBe(true);
  });

  it('bounds fatal HLS recovery and retries on request', async () => {
    hlsMock.isSupported.mockReturnValue(true);
    const { getByRole, queryByRole } = render(VideoPlayer, {
      props: { playlist: 'https://example.com/video.m3u8' },
    });
    await waitFor(() => expect(hlsMock.on).toHaveBeenCalled());
    const onError = hlsMock.on.mock.calls.find(([event]) => event === 'error')[1];
    onError('error', { fatal: true, type: 'networkError' });
    expect(hlsMock.loadSource).toHaveBeenCalledTimes(2);
    onError('error', { fatal: true, type: 'mediaError' });
    expect(hlsMock.recoverMediaError).toHaveBeenCalledTimes(1);
    onError('error', { fatal: true, type: 'networkError' });
    await waitFor(() => expect(getByRole('alert')).toBeTruthy());
    await fireEvent.click(getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(hlsMock.attachMedia).toHaveBeenCalledTimes(2));
    expect(queryByRole('alert')).toBeNull();
    expect(hlsMock.destroy).toHaveBeenCalled();
  });

  it('defers recovery for an offscreen manifest failure until visible', async () => {
    const observers = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback) {
          this.callback = callback;
          observers.push(this);
        }
        observe() {}
        disconnect() {}
      },
    );
    hlsMock.isSupported.mockReturnValue(true);
    render(VideoPlayer, { props: { playlist: 'https://example.com/video.m3u8' } });
    observers[0].callback([{ isIntersecting: true }]);
    await waitFor(() => expect(hlsMock.on).toHaveBeenCalled());
    const onError = hlsMock.on.mock.calls.find(([event]) => event === 'error')[1];
    onError('error', { fatal: true, type: 'networkError' });
    expect(hlsMock.loadSource).toHaveBeenCalledTimes(1);
    expect(hlsMock.startLoad).not.toHaveBeenCalled();
    observers[1].callback([{ isIntersecting: true }]);
    expect(hlsMock.loadSource).toHaveBeenCalledTimes(2);
    expect(hlsMock.startLoad).toHaveBeenCalledTimes(1);
  });

  it('unloads native playback offscreen and restores its position', async () => {
    const observers = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback) {
          this.callback = callback;
          observers.push(this);
        }
        observe() {}
        disconnect() {}
      },
    );
    hlsMock.isSupported.mockReturnValue(false);
    const { container } = render(VideoPlayer, { props: { playlist: 'https://example.com/video.m3u8' } });
    const video = container.querySelector('video');
    observers[0].callback([{ isIntersecting: true }]);
    await waitFor(() => expect(hlsMock.isSupported).toHaveBeenCalled());
    expect(video.hasAttribute('src')).toBe(false);
    observers[1].callback([{ isIntersecting: true }]);
    expect(video.src).toBe('https://example.com/video.m3u8');
    video.currentTime = 12;
    observers[1].callback([{ isIntersecting: false }]);
    expect(video.hasAttribute('src')).toBe(false);
    observers[1].callback([{ isIntersecting: true }]);
    video.currentTime = 0;
    await fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(12);
    await fireEvent.error(video);
    expect(container.querySelector('[role="alert"]')).toBeTruthy();
  });
});

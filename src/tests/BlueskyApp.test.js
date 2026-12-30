import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

const mocks = vi.hoisted(() => ({
  getTimeline: vi.fn(),
  getRecord: vi.fn(),
  putRecord: vi.fn(),
}));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('../lib/auth.svelte.js', () => ({
  auth: {
    session: { did: 'did:example:me', handle: 'me.test' },
    isLoading: false,
    init: vi.fn(),
    agent: {
      getTimeline: mocks.getTimeline,
      com: { atproto: { repo: { getRecord: mocks.getRecord, putRecord: mocks.putRecord } } },
    },
  },
}));

import BlueskyApp from '../lib/BlueskyApp.svelte';
import { checkpointKey, LEGACY_SYNC_COLLECTION, SYNC_COLLECTION } from '../lib/oauth.js';

const CHECKPOINT_KEY = checkpointKey('did:example:me');

const post = (uri, indexedAt) => ({
  post: {
    uri,
    indexedAt,
    author: { did: 'did:example:author', handle: 'author.test' },
    record: { text: uri, createdAt: indexedAt },
  },
});

let scrollIntoView;

describe('timeline restoration', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    window.scrollBy = vi.fn();
    window.scrollTo = vi.fn();
    mocks.getRecord.mockRejectedValue({ status: 404 });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('isolates a broken post and keeps its scroll anchor when retrying', async () => {
    let broken = true;
    const badPost = post('bad', '2024-01-03T00:00:00Z');
    Object.defineProperty(badPost.post.author, 'displayName', {
      get() {
        if (broken) throw new Error('broken post');
        return 'Recovered author';
      },
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.getTimeline.mockResolvedValue({
      data: { feed: [badPost, post('good', '2024-01-02T00:00:00Z')] },
    });

    const { getByRole, getByText } = render(BlueskyApp);
    await waitFor(() => expect(getByText('This post could not be displayed.')).toBeTruthy());
    expect(getByText('good')).toBeTruthy();
    const article = getByRole('alert').closest('article');
    expect(article.dataset.feedKey).toBe('bad');

    broken = false;
    await fireEvent.click(getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(getByText('Recovered author')).toBeTruthy());
    expect(getByText('Recovered author').closest('article')).toBe(article);
  });

  it('stops at the timestamp floor when all saved anchors are gone', async () => {
    localStorage.setItem(
      CHECKPOINT_KEY,
      JSON.stringify({
        anchors: [{ key: 'deleted' }],
        targetSortAt: Date.parse('2024-01-02T00:00:00Z'),
        savedAt: 123,
      }),
    );
    mocks.getTimeline
      .mockResolvedValueOnce({ data: { feed: [post('new', '2024-01-03T00:00:00Z')], cursor: 'next' } })
      .mockResolvedValueOnce({ data: { feed: [post('old', '2024-01-01T23:00:00Z')], cursor: 'older' } });

    render(BlueskyApp);
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
    expect(mocks.getTimeline).toHaveBeenCalledTimes(2);
    expect(scrollIntoView.mock.instances[0].dataset.feedKey).toBe('old');
  });

  it.each([
    [300, 'local'],
    [100, 'remote'],
  ])('restores the latest saved checkpoint when local savedAt is %s', async (localSavedAt, expected) => {
    localStorage.setItem(
      CHECKPOINT_KEY,
      JSON.stringify({
        anchors: [{ key: 'local' }],
        targetSortAt: 1,
        savedAt: localSavedAt,
      }),
    );
    mocks.getRecord.mockResolvedValue({
      data: { value: { checkpoint: { anchors: [{ key: 'remote' }], targetSortAt: 1, savedAt: 200 } } },
    });
    mocks.getTimeline.mockResolvedValue({
      data: { feed: [post('local', '2024-01-03T00:00:00Z'), post('remote', '2024-01-02T00:00:00Z')] },
    });
    render(BlueskyApp);
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
    expect(scrollIntoView.mock.instances[0].dataset.feedKey).toBe(expected);
  });

  it('saves visible and following timeline anchors after a user scroll', async () => {
    const repost = post('same', '2024-01-02T00:00:00Z');
    repost.reason = {
      $type: 'app.bsky.feed.defs#reasonRepost',
      by: { did: 'did:example:reposter', handle: 'reposter.test' },
      indexedAt: '2024-01-03T00:00:00Z',
    };
    mocks.getTimeline.mockResolvedValue({
      data: { feed: [repost, post('same', '2024-01-02T00:00:00Z')] },
    });
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 100 });
    render(BlueskyApp);
    await waitFor(() => expect(document.body.textContent).not.toContain('Restoring position...'));
    await fireEvent.wheel(window);
    await fireEvent.scroll(window);
    await fireEvent(window, new Event('pagehide'));
    const saved = JSON.parse(localStorage.getItem(CHECKPOINT_KEY));
    expect(saved.anchors.map((anchor) => anchor.key)).toEqual(['same|repost:did:example:reposter', 'same']);
    expect(saved.targetSortAt).toBe(Date.parse('2024-01-03T00:00:00Z'));
    rect.mockRestore();
  });

  it('restores the post saved at the top after newer posts arrive', async () => {
    mocks.getTimeline.mockResolvedValueOnce({ data: { feed: [post('saved', '2024-01-02T00:00:00Z')] } });
    mocks.putRecord.mockResolvedValue({});
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 100 });
    render(BlueskyApp);
    await waitFor(() => expect(document.body.textContent).not.toContain('Restoring position...'));
    await fireEvent.wheel(window);
    await fireEvent.scroll(window);
    await waitFor(() => expect(mocks.putRecord).toHaveBeenCalledTimes(1));
    const saved = JSON.parse(localStorage.getItem(CHECKPOINT_KEY));
    expect(saved.anchors[0].key).toBe('saved');
    expect(mocks.putRecord.mock.calls[0][0].record.lastViewedUri).toBe('saved');
    expect(mocks.putRecord.mock.calls[0][0].collection).toBe(SYNC_COLLECTION);

    cleanup();
    mocks.getTimeline
      .mockResolvedValueOnce({ data: { feed: [post('new', '2024-01-03T00:00:00Z')], cursor: 'next' } })
      .mockResolvedValueOnce({ data: { feed: [post('saved', '2024-01-02T00:00:00Z')] } });
    render(BlueskyApp);
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
    expect(scrollIntoView.mock.instances[0].dataset.feedKey).toBe('saved');
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('restores anchors in existing checkpoints marked at top', async () => {
    localStorage.setItem(CHECKPOINT_KEY, JSON.stringify({ anchors: [{ key: 'saved' }], targetSortAt: 1, savedAt: 123, atTop: true }));
    mocks.getTimeline.mockResolvedValue({
      data: { feed: [post('new', '2024-01-03T00:00:00Z'), post('saved', '2024-01-02T00:00:00Z')] },
    });
    render(BlueskyApp);
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
    expect(scrollIntoView.mock.instances[0].dataset.feedKey).toBe('saved');
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('still restores the top for an anchorless top checkpoint', async () => {
    localStorage.setItem(CHECKPOINT_KEY, JSON.stringify({ anchors: [], targetSortAt: 0, savedAt: 123, atTop: true }));
    mocks.getTimeline.mockResolvedValue({ data: { feed: [post('new', '2024-01-03T00:00:00Z')] } });
    render(BlueskyApp);
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith(0, 0));
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('does not save or jump while startup is pending after user interaction', async () => {
    const checkpoint = { anchors: [{ key: 'old' }], targetSortAt: 123, savedAt: 123 };
    localStorage.setItem(CHECKPOINT_KEY, JSON.stringify(checkpoint));
    mocks.getTimeline.mockResolvedValue({ data: { feed: [post('old', '2024-01-01T00:00:00Z')] } });
    let finishRemote;
    const pending = new Promise((resolve) => {
      finishRemote = resolve;
    });
    mocks.getRecord.mockReturnValue(pending);

    render(BlueskyApp);
    await waitFor(() => expect(mocks.getRecord).toHaveBeenCalled());
    await fireEvent.wheel(window);
    await fireEvent.scroll(window);
    await fireEvent(window, new Event('pagehide'));
    expect(JSON.parse(localStorage.getItem(CHECKPOINT_KEY))).toEqual(checkpoint);
    expect(mocks.putRecord).not.toHaveBeenCalled();
    finishRemote({ data: { value: null } });
    await waitFor(() => expect(document.body.textContent).not.toContain('Restoring position...'));
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('restores the newer legacy checkpoint when both collections exist', async () => {
    mocks.getRecord.mockImplementation(({ collection }) =>
      Promise.resolve({
        data: {
          value: {
            checkpoint: {
              anchors: [{ key: collection === LEGACY_SYNC_COLLECTION ? 'legacy' : 'current' }],
              targetSortAt: 1,
              savedAt: collection === LEGACY_SYNC_COLLECTION ? 200 : 100,
            },
          },
        },
      }),
    );
    mocks.getTimeline.mockResolvedValue({
      data: { feed: [post('legacy', '2024-01-03T00:00:00Z'), post('current', '2024-01-02T00:00:00Z')] },
    });
    render(BlueskyApp);
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
    expect(scrollIntoView.mock.instances[0].dataset.feedKey).toBe('legacy');
  });

  it.each([SYNC_COLLECTION, LEGACY_SYNC_COLLECTION])('restores and continues syncing when %s has no record', async (missingCollection) => {
    mocks.getRecord.mockImplementation(({ collection }) =>
      collection === missingCollection
        ? Promise.reject({ status: 400, error: 'RecordNotFound' })
        : Promise.resolve({ data: { value: { checkpoint: { anchors: [{ key: 'saved' }], targetSortAt: 1, savedAt: 123 } } } }),
    );
    mocks.getTimeline.mockResolvedValue({ data: { feed: [post('saved', '2024-01-02T00:00:00Z')] } });
    mocks.putRecord.mockResolvedValue({});
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 100 });
    render(BlueskyApp);
    await waitFor(() => expect(document.body.textContent).not.toContain('Restoring position...'));
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain('Reload to retry syncing');
    await fireEvent.wheel(window);
    await fireEvent.scroll(window);
    await waitFor(() => expect(mocks.putRecord).toHaveBeenCalledTimes(1));
  });

  it('allows syncing when neither remote checkpoint exists', async () => {
    mocks.getRecord.mockRejectedValue({ status: 400, error: 'RecordNotFound' });
    mocks.getTimeline.mockResolvedValue({ data: { feed: [post('saved', '2024-01-02T00:00:00Z')] } });
    mocks.putRecord.mockResolvedValue({});
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 100 });
    render(BlueskyApp);
    await waitFor(() => expect(document.body.textContent).not.toContain('Restoring position...'));
    expect(document.body.textContent).not.toContain('Reload to retry syncing');
    await fireEvent.wheel(window);
    await fireEvent.scroll(window);
    await waitFor(() => expect(mocks.putRecord).toHaveBeenCalledTimes(1));
  });

  it.each([{ status: 503 }, { status: 400, error: 'InvalidRequest' }])(
    'does not overwrite remote checkpoints when a collection fails: %o',
    async (error) => {
      mocks.getRecord.mockImplementation(({ collection }) =>
        Promise.reject(collection === LEGACY_SYNC_COLLECTION ? error : { status: 404 }),
      );
      mocks.getTimeline.mockResolvedValue({ data: { feed: [post('saved', '2024-01-02T00:00:00Z')] } });
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 100 });
      render(BlueskyApp);
      await waitFor(() => expect(document.body.textContent).not.toContain('Restoring position...'));
      await fireEvent.wheel(window);
      await fireEvent.scroll(window);
      await fireEvent(window, new Event('pagehide'));
      expect(mocks.putRecord).not.toHaveBeenCalled();
      expect(localStorage.getItem(CHECKPOINT_KEY)).not.toBeNull();
      expect(document.body.textContent).toContain('Reload to retry syncing');
    },
  );
});

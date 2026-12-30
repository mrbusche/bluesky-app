import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

const mocks = vi.hoisted(() => ({
  getPostThread: vi.fn(),
  like: vi.fn(),
  deleteLike: vi.fn(),
}));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/state', async () => {
  const { SvelteMap } = await import('svelte/reactivity');
  const params = new SvelteMap([['id', 'first']]);
  return {
    page: {
      params: {
        get id() {
          return params.get('id');
        },
      },
    },
    setTestId: (id) => params.set('id', id),
  };
});
vi.mock('#lib/auth.svelte.js', () => ({
  auth: {
    session: { did: 'did:plc:me' },
    agent: { getPostThread: mocks.getPostThread, like: mocks.like, deleteLike: mocks.deleteLike },
    init: vi.fn(),
  },
}));

import { setTestId } from '$app/state';

import ThreadPage from '../routes/thread/[id]/+page.svelte';

function thread(text) {
  return {
    data: {
      thread: {
        post: {
          uri: `at://did:plc:author/app.bsky.feed.post/${text}`,
          cid: 'cid',
          author: { did: 'did:plc:author', handle: 'author.test' },
          record: { text, createdAt: '2024-01-01T00:00:00Z' },
        },
      },
    },
  };
}

describe('thread loading', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setTestId('first');
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('keeps the new request loading and ignores a late response from the old thread', async () => {
    let resolveOld;
    let resolveNew;
    mocks.getPostThread
      .mockImplementationOnce(() => new Promise((resolve) => (resolveOld = resolve)))
      .mockImplementationOnce(() => new Promise((resolve) => (resolveNew = resolve)));
    const { container } = render(ThreadPage);
    await waitFor(() => expect(mocks.getPostThread).toHaveBeenCalledTimes(1));
    const oldSignal = mocks.getPostThread.mock.calls[0][1].signal;
    setTestId('second');
    await waitFor(() => expect(mocks.getPostThread).toHaveBeenCalledTimes(2));
    expect(oldSignal.aborted).toBe(true);

    resolveOld(thread('old post'));
    await Promise.resolve();
    await tick();
    expect(container.querySelector('.animate-spin')).toBeTruthy();
    expect(screen.queryByText('old post')).toBeNull();
    resolveNew(thread('new post'));
    await waitFor(() => expect(screen.getByText('new post')).toBeTruthy());
  });

  it('clears an earlier error when loading another thread', async () => {
    mocks.getPostThread.mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(thread('new post'));
    render(ThreadPage);
    await waitFor(() => expect(screen.getByText('Failed to fetch thread data.')).toBeTruthy());
    setTestId('second');
    await waitFor(() => expect(screen.getByText('new post')).toBeTruthy());
    expect(screen.queryByText('Failed to fetch thread data.')).toBeNull();
  });

  it('keeps other thread posts visible when one post fails to render', async () => {
    const response = thread('good post');
    const bad = thread('bad post').data.thread;
    Object.defineProperty(bad.post.author, 'displayName', {
      get() {
        throw new Error('broken post');
      },
    });
    response.data.thread.parent = bad;
    mocks.getPostThread.mockResolvedValue(response);

    render(ThreadPage);
    await waitFor(() => expect(screen.getByText('This post could not be displayed.')).toBeTruthy());
    expect(screen.getByText('good post')).toBeTruthy();
  });

  it('updates the displayed post optimistically and confirms a successful like', async () => {
    let resolveLike;
    mocks.getPostThread.mockResolvedValueOnce(thread('post'));
    mocks.like.mockImplementationOnce(() => new Promise((resolve) => (resolveLike = resolve)));
    mocks.deleteLike.mockResolvedValueOnce({});

    render(ThreadPage);
    await screen.findByText('post');
    await fireEvent.click(screen.getByRole('button', { name: 'Like post' }));
    expect(screen.getByRole('button', { name: 'Unlike post' })).toBeTruthy();
    resolveLike({ uri: 'at://like/1' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Unlike post' })).toBeTruthy());
    await tick();
    expect(screen.getByRole('button', { name: 'Unlike post' })).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Unlike post' }));
    expect(mocks.deleteLike).toHaveBeenCalledWith('at://like/1');
    expect(mocks.getPostThread).toHaveBeenCalledTimes(1);
  });

  it('shows loading and restores server data when a like fails', async () => {
    let resolveRefresh;
    mocks.getPostThread
      .mockResolvedValueOnce(thread('post'))
      .mockImplementationOnce(() => new Promise((resolve) => (resolveRefresh = resolve)));
    mocks.like.mockRejectedValueOnce(new Error('failed'));

    const { container } = render(ThreadPage);
    await screen.findByText('post');
    await fireEvent.click(screen.getByRole('button', { name: 'Like post' }));
    await waitFor(() => expect(mocks.getPostThread).toHaveBeenCalledTimes(2));
    expect(container.querySelector('.animate-spin')).toBeTruthy();
    expect(screen.queryByText('post')).toBeNull();
    resolveRefresh(thread('post'));
    await screen.findByText('post');
    expect(screen.getByRole('button', { name: 'Like post' })).toBeTruthy();
  });

  it('does not refresh the new thread when a like on the old thread fails', async () => {
    let rejectLike;
    mocks.getPostThread.mockResolvedValueOnce(thread('old post')).mockResolvedValueOnce(thread('new post'));
    mocks.like.mockImplementationOnce(() => new Promise((_, reject) => (rejectLike = reject)));
    render(ThreadPage);
    await waitFor(() => expect(screen.getByText('old post')).toBeTruthy());
    await fireEvent.click(screen.getByRole('button', { name: 'Like post' }));
    setTestId('second');
    await waitFor(() => expect(screen.getByText('new post')).toBeTruthy());
    rejectLike(new Error('failed'));
    await waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(mocks.getPostThread).toHaveBeenCalledTimes(2);
  });

  it('cancels a like-failure refresh on navigation and ignores its late result', async () => {
    let resolveRefresh;
    mocks.getPostThread
      .mockResolvedValueOnce(thread('old post'))
      .mockImplementationOnce(() => new Promise((resolve) => (resolveRefresh = resolve)))
      .mockResolvedValueOnce(thread('new post'));
    mocks.like.mockRejectedValueOnce(new Error('failed'));
    render(ThreadPage);
    await waitFor(() => expect(screen.getByText('old post')).toBeTruthy());
    await fireEvent.click(screen.getByRole('button', { name: 'Like post' }));
    await waitFor(() => expect(mocks.getPostThread).toHaveBeenCalledTimes(2));
    const refreshSignal = mocks.getPostThread.mock.calls[1][1].signal;
    setTestId('second');
    await waitFor(() => expect(screen.getByText('new post')).toBeTruthy());
    expect(refreshSignal.aborted).toBe(true);

    resolveRefresh(thread('stale post'));
    await Promise.resolve();
    await tick();
    expect(screen.queryByText('stale post')).toBeNull();
    expect(screen.getByText('new post')).toBeTruthy();
  });
});

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import SafeFeedPost from '../lib/SafeFeedPost.svelte';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('post rendering boundaries', () => {
  it('isolates attachment failures and lets the user retry without losing the post', async () => {
    let broken = true;
    const embed = {
      get images() {
        if (broken) throw new Error('broken attachment');
        return [];
      },
    };
    const item = {
      post: {
        uri: 'at://did:plc:author/app.bsky.feed.post/1',
        author: { did: 'did:plc:author', handle: 'author.test' },
        record: { text: 'Post content', createdAt: '2024-01-01T00:00:00Z' },
        embed,
      },
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(SafeFeedPost, { props: { item } });
    await waitFor(() => expect(screen.getByText('This attachment could not be displayed.')).toBeTruthy());
    expect(screen.getByText('Post content')).toBeTruthy();
    broken = false;
    await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText('This attachment could not be displayed.')).toBeNull());
    expect(screen.getByText('Post content')).toBeTruthy();
  });
});

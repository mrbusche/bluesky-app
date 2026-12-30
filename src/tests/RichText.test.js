import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import FeedPost from '../lib/FeedPost.svelte';
import QuotedPost from '../lib/QuotedPost.svelte';

afterEach(cleanup);

describe('rich text in posts', () => {
  const text = '@old.test #svelte <script>';
  const facets = [
    { index: { byteStart: 0, byteEnd: 9 }, features: [{ $type: 'app.bsky.richtext.facet#mention', did: 'did:plc:alice' }] },
    { index: { byteStart: 10, byteEnd: 17 }, features: [{ $type: 'app.bsky.richtext.facet#tag', tag: 'svelte' }] },
  ];

  it('renders facets safely and opens feed mentions by DID', async () => {
    const onprofile = vi.fn();
    const item = {
      post: {
        uri: 'at://did:plc:author/app.bsky.feed.post/1',
        author: { did: 'did:plc:author', handle: 'author.test' },
        record: { text, facets, createdAt: '2024-01-01T00:00:00Z' },
      },
    };
    const { container } = render(FeedPost, { props: { item, onprofile } });
    await fireEvent.click(screen.getByRole('button', { name: '@old.test' }));
    expect(onprofile).toHaveBeenCalledWith({ handle: 'did:plc:alice' });
    expect(screen.getByRole('link', { name: '#svelte' }).getAttribute('href')).toBe('https://bsky.app/hashtag/svelte');
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<script>');
  });

  it('opens quoted mentions by DID', async () => {
    const showUserProfile = vi.fn();
    render(QuotedPost, { props: { quotedPost: { author: { handle: 'author.test' }, value: { text, facets } }, showUserProfile } });
    await fireEvent.click(screen.getByRole('button', { name: '@old.test' }));
    expect(showUserProfile).toHaveBeenCalledWith('did:plc:alice');
  });

  it('renders external links and preserves line breaks as text', () => {
    const value = {
      text: 'site\nnext',
      facets: [{ index: { byteStart: 0, byteEnd: 4 }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: 'https://example.com' }] }],
    };
    const { container } = render(QuotedPost, { props: { quotedPost: { author: { handle: 'author.test' }, value } } });
    const link = screen.getByRole('link', { name: 'site' });
    expect(link.getAttribute('href')).toBe('https://example.com');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(container.textContent).toContain('site\nnext');
  });
});

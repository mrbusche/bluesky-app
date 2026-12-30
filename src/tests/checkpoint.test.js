import { describe, expect, it } from 'vite-plus/test';

import { findRestoreTarget, getFeedItemKey, getFeedItemSortTime } from '../lib/utils.js';

const item = (uri, indexedAt, reason) => ({
  post: { uri, indexedAt, record: { createdAt: '2020-01-01T00:00:00Z' } },
  reason,
});

describe('timeline checkpoints', () => {
  it('distinguishes reposts and uses their timeline time', () => {
    const original = item('post', '2024-01-01T00:00:00Z');
    const repost = item('post', '2024-01-01T00:00:00Z', {
      $type: 'app.bsky.feed.defs#reasonRepost',
      by: { did: 'did:example:alice' },
      indexedAt: '2024-02-01T00:00:00Z',
    });
    expect(getFeedItemKey(original)).toBe('post');
    expect(getFeedItemKey(repost)).toBe('post|repost:did:example:alice');
    expect(getFeedItemSortTime(repost)).toBe(Date.parse('2024-02-01T00:00:00Z'));
    expect(findRestoreTarget([original, repost], { anchors: [{ key: getFeedItemKey(repost) }] })).toEqual({ index: 1, exact: true });
  });

  it('prefers the first surviving anchor after a deletion', () => {
    const feed = [item('new', '2024-01-03T00:00:00Z'), item('next', '2024-01-02T00:00:00Z')];
    expect(findRestoreTarget(feed, { anchors: [{ key: 'deleted' }, { key: 'next' }] })).toEqual({ index: 1, exact: true });
  });

  it('waits for the timestamp floor before falling back to the closest item', () => {
    const feed = [item('new', '2024-01-03T00:00:00Z'), item('old', '2024-01-01T00:00:00Z')];
    const checkpoint = { anchors: [{ key: 'deleted' }], targetSortAt: Date.parse('2024-01-01T06:00:00Z') };
    expect(findRestoreTarget(feed, checkpoint)).toBeNull();
    expect(findRestoreTarget(feed, checkpoint, true)).toEqual({ index: 1, exact: false });
    expect(findRestoreTarget(feed, { anchors: [], targetSortAt: 0 }, true)).toBeNull();
  });
});

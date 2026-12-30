// Shared utility functions used across components

export const isExternalUrl = (url) => /^(https?:)?\/\//i.test(url || '');

export const escapeHtml = (unsafe) => {
  if (!unsafe) return '';
  return unsafe.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
};

// Renders text with Bluesky facets (links) into HTML. Consumers should insert with {@html ...}
export const renderTextWithLinks = (text, facets) => {
  if (!text) return '';
  if (!facets || facets.length === 0) {
    return escapeHtml(text).replace(/\n/g, '<br>');
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const bytes = encoder.encode(text);

  const sortedFacets = [...facets].sort((a, b) => a.index.byteStart - b.index.byteStart);

  let result = '';
  let lastIndex = 0;

  for (const facet of sortedFacets) {
    const { byteStart, byteEnd } = facet.index;

    if (byteStart > lastIndex) {
      const beforeBytes = bytes.slice(lastIndex, byteStart);
      const beforeText = decoder.decode(beforeBytes);
      result += escapeHtml(beforeText);
    }

    const facetBytes = bytes.slice(byteStart, byteEnd);
    const facetText = decoder.decode(facetBytes);

    const linkFeature = facet.features?.find((f) => f.$type === 'app.bsky.richtext.facet#link');
    const mentionFeature = facet.features?.find((f) => f.$type === 'app.bsky.richtext.facet#mention');

    if (linkFeature?.uri && isExternalUrl(linkFeature.uri)) {
      result += `<a href="${escapeHtml(linkFeature.uri)}" target="_blank" rel="noopener noreferrer" class="text-blue-400 hover:underline">${escapeHtml(
        facetText,
      )}</a>`;
    } else if (mentionFeature?.did) {
      // Render mention as a clickable span with data attribute
      result += `<span class="text-blue-400 hover:underline cursor-pointer" data-mention-did="${escapeHtml(mentionFeature.did)}" role="button" tabindex="0">${escapeHtml(
        facetText,
      )}</span>`;
    } else {
      result += escapeHtml(facetText);
    }

    lastIndex = byteEnd;
  }

  if (lastIndex < bytes.length) {
    const afterBytes = bytes.slice(lastIndex);
    const afterText = decoder.decode(afterBytes);
    result += escapeHtml(afterText);
  }

  return result.replace(/\n/g, '<br>');
};

export const formatPostDate = (dateString) => {
  const postDate = new Date(dateString);
  const now = new Date();
  const diffInMs = now - postDate;
  const diffInMinutes = Math.floor(diffInMs / 60000);
  const diffInHours = Math.floor(diffInMs / 3600000);
  const diffInDays = Math.floor(diffInMs / 86400000);

  if (diffInMinutes < 60) {
    return `${diffInMinutes}m`;
  }
  if (diffInHours < 24) {
    return `${diffInHours}h`;
  }
  if (diffInDays <= 31) {
    return `${diffInDays}d`;
  }
  const month = postDate.getMonth() + 1;
  const day = postDate.getDate();
  const year = postDate.getFullYear();
  return `${month}/${day}/${year}`;
};

export async function toggleLike(agent, post, updateStateCallback) {
  if (!agent || !post) return;

  const likeUri = post.viewer?.like;
  const isLiked = !!likeUri;
  const uri = post.uri;
  const cid = post.cid;

  // Optimistic update
  const optimisticLikeCount = (post.likeCount || 0) + (isLiked ? -1 : 1);
  const optimisticViewer = { ...post.viewer, like: isLiked ? undefined : 'pending' };

  updateStateCallback(uri, {
    likeCount: optimisticLikeCount < 0 ? 0 : optimisticLikeCount,
    viewer: optimisticViewer,
  });

  try {
    if (isLiked) {
      await agent.deleteLike(likeUri);
      // Final update (success) - confirm removal
      updateStateCallback(uri, {
        viewer: { ...post.viewer, like: undefined },
      });
    } else {
      const response = await agent.like(uri, cid);
      // Final update (success) - confirm addition with new URI
      updateStateCallback(uri, {
        viewer: { ...post.viewer, like: response.uri },
      });
    }
  } catch (error) {
    console.error('Like/unlike error:', error);
    throw error;
  }
}

// Flatten the recursive thread structure into a linear array for display
export function flattenThread(thread) {
  let posts = [];

  // Add parents (recursively)
  if (thread.parent) {
    posts = [...flattenThread(thread.parent)];
  }

  // Add current post
  if (thread.post) {
    // Convert to the format FeedPost expects (similar to timeline item)
    posts.push({
      post: thread.post,
      // We don't always have reason/reply context in the thread view the same way,
      // but we construct a basic item
      reply: thread.parent ? { parent: thread.parent.post } : undefined,
    });
  }

  // Add replies (we generally just want the linear conversation,
  // but if there are multiple replies, we might just show the main chain or immediate replies)
  // For this view, let's strictly show the chain leading to the selected post
  // and maybe immediate replies if the selected post is the parent.
  // However, the requirement is "view all posts in the thread".
  // A linear conversation usually implies following the replies of the author.

  if (thread.replies && thread.replies.length > 0) {
    // Sort by time
    const sortedReplies = thread.replies.slice((a, b) => new Date(a.post.record.createdAt) - new Date(b.post.record.createdAt));

    // We add all replies to the flattened list
    for (const reply of sortedReplies) {
      // Filter out replies not by the original author
      if (reply.post.author.did !== thread.post.author.did) continue;

      // We only recurse if it's part of the same conversation "thread" visually
      // For simplicity in this view, let's flatten one level deep or
      // checking if it's the same author to keep the "Thread" feel
      posts.push({
        post: reply.post,
        reply: { parent: thread.post },
      });

      // If we wanted deep recursion for replies-to-replies:
      // posts = [...posts, ...flattenReplies(reply)];
    }
  }

  return posts;
}

const getRootUri = (item) => item.post.record?.reply?.root?.uri || item.reply?.root?.uri || item.post.uri;
const getParentUri = (item) => item.post.record?.reply?.parent?.uri || item.reply?.parent?.uri;

const isPostView = (view) => view?.$type === 'app.bsky.feed.defs#postView';

// Groups an author's posts from the same thread, even when they are not adjacent in the feed.
// Each group takes the position of its first post in the feed; its items are ordered oldest first.
export function processFeed(posts) {
  const threads = new Map();
  const seen = new Set();

  for (const item of posts) {
    const itemKey = getFeedItemKey(item);
    if (seen.has(itemKey)) continue;
    seen.add(itemKey);

    // Reposts are separate timeline events, so they are only grouped with the same reposter's reposts
    const reposter = item.reason?.$type === 'app.bsky.feed.defs#reasonRepost' ? item.reason.by?.did : '';
    const threadKey = `${reposter}|${item.post.author.did}|${getRootUri(item)}`;

    if (!threads.has(threadKey)) threads.set(threadKey, []);
    threads.get(threadKey).push(item);
  }

  return Array.from(threads, ([threadKey, thread]) => toFeedEntry(threadKey, thread));
}

// Like bsky.app, a thread shows its root, the newest post's parent and the newest post.
// Posts that are not feed items themselves come from the reply context and are marked isContext.
function toFeedEntry(threadKey, thread) {
  const newest = thread.reduce((a, b) => (Date.parse(b.post.record?.createdAt) > Date.parse(a.post.record?.createdAt) ? b : a));

  const find = (uri, replyField) => {
    if (!uri) return null;
    const feedItem = thread.find((item) => item.post.uri === uri);
    if (feedItem) return feedItem;
    const post = thread.map((item) => item.reply?.[replyField]).find((view) => view?.uri === uri && isPostView(view));
    return post ? { post, isContext: true } : null;
  };

  const root = find(getRootUri(newest), 'root');
  const parent = find(getParentUri(newest), 'parent');
  const items = [root, parent?.post.uri === root?.post.uri ? null : parent, newest].filter(
    (item, index) => item && (index === 2 || item.post.uri !== newest.post.uri),
  );

  if (items.length === 1) return { type: 'post', key: getFeedItemKey(newest), item: newest };

  // Index of the first shown post that has hidden posts above it, or -1
  const gapIndex = items.findIndex((item, index) => {
    const parentUri = getParentUri(item);
    return parentUri && parentUri !== items[index - 1]?.post.uri;
  });

  return { type: 'threadGroup', key: `thread:${threadKey}`, items, gapIndex };
}

// Share a post using the Web Share API (with fallback to clipboard)
export async function sharePost(post) {
  if (!post?.uri || !post?.author?.handle) return { success: false, method: null };

  // Validate AT Protocol URI format: at://did:plc:xxxxx/app.bsky.feed.post/xxxxx
  // Should have format: at://<did>/<collection>/<rkey>
  const uriParts = post.uri.split('/');
  if (uriParts.length < 5 || !uriParts[0].startsWith('at:') || !uriParts[2].startsWith('did:')) {
    return { success: false, method: null };
  }

  const postId = uriParts[uriParts.length - 1];
  const authorHandle = post.author.handle;

  const postUrl = `https://bsky.app/profile/${authorHandle}/post/${postId}`;
  const postText = post.record?.text || '';
  const shareData = {
    title: `Post by ${post.author.displayName || post.author.handle}`,
    text: postText ? `${postText}\n\n` : '',
    url: postUrl,
  };

  // Check if Web Share API is supported
  if (navigator.share) {
    try {
      await navigator.share(shareData);
      return { success: true, method: 'share' };
    } catch (error) {
      // User cancelled or error occurred
      if (error.name !== 'AbortError') {
        console.error('Share failed:', error);
        // Try clipboard fallback on error
        try {
          const textToShare = `${shareData.text}${shareData.url}`;
          await navigator.clipboard.writeText(textToShare);
          return { success: true, method: 'clipboard' };
        } catch (clipboardError) {
          console.error('Clipboard copy failed:', clipboardError);
          return { success: false, method: null };
        }
      }
      return { success: false, method: null };
    }
  } else {
    // Fallback to clipboard
    try {
      const textToShare = `${shareData.text}${shareData.url}`;
      await navigator.clipboard.writeText(textToShare);
      return { success: true, method: 'clipboard' };
    } catch (error) {
      console.error('Clipboard copy failed:', error);
      return { success: false, method: null };
    }
  }
}

export function getTimelineSortTimestampMs(item) {
  const ts = item?.reason?.indexedAt || item?.post?.indexedAt || item?.post?.record?.createdAt;
  if (!ts) return null;
  const ms = Date.parse(ts);
  return Number.isFinite(ms) ? ms : null;
}

export function getFeedItemKey(item) {
  const uri = item?.post?.uri;
  if (!uri) return null;
  if (item.reason?.$type === 'app.bsky.feed.defs#reasonRepost' && item.reason.by?.did) {
    return `${uri}|repost:${item.reason.by.did}`;
  }
  return uri;
}

export function getFeedEntryKey(entry) {
  if (!entry) return null;
  return entry.key || getFeedItemKey(entry.item);
}

export function getFeedItemSortTime(item) {
  return getTimelineSortTimestampMs(item) ?? 0;
}

export function findRestoreTarget(items, checkpoint, crossedFloor = false) {
  if (!checkpoint || !items.length) return null;
  for (const anchor of checkpoint.anchors || []) {
    const index = items.findIndex((item) => getFeedItemKey(item) === anchor.key);
    if (index !== -1) return { index, exact: true };
  }
  if (!crossedFloor || !Number.isFinite(checkpoint.targetSortAt) || checkpoint.targetSortAt <= 0) return null;

  let index = -1;
  let distance = Infinity;
  items.forEach((item, i) => {
    const time = getFeedItemSortTime(item);
    if (time && Math.abs(time - checkpoint.targetSortAt) < distance) {
      index = i;
      distance = Math.abs(time - checkpoint.targetSortAt);
    }
  });
  return index < 0 ? null : { index, exact: false };
}

export function findCheckpointTarget(rawPosts, checkpoint) {
  if (!checkpoint) return null;

  // 1. Exact match against any saved anchor (top visible post + next few posts)
  const anchors = checkpoint.anchors?.length ? checkpoint.anchors : checkpoint.uri ? [checkpoint.uri] : [];

  for (const uri of anchors) {
    const el = document.getElementById(uri);
    if (el) return { element: el, uri, exact: true };
  }

  // 2. Timestamp floor: only fall back once we've fetched past targetTimestamp
  const targetTs = checkpoint.postTimestamp;
  if (!Number.isFinite(targetTs) || rawPosts.length === 0) return null;

  const oldestFetchedTs = getTimelineSortTimestampMs(rawPosts[rawPosts.length - 1]);
  if (oldestFetchedTs === null || oldestFetchedTs > targetTs) {
    return null; // Haven't reached the saved time window yet; keep fetching
  }

  // Find the rendered post closest to targetTs
  let best = null;
  let minDiff = Number.POSITIVE_INFINITY;

  for (const el of document.querySelectorAll('main article[id]')) {
    const post = rawPosts.find((item) => item.post.uri === el.id);
    const ts = getTimelineSortTimestampMs(post);
    if (ts === null) continue;

    const diff = Math.abs(ts - targetTs);
    if (diff < minDiff) {
      minDiff = diff;
      best = { element: el, uri: el.id, timestamp: ts, exact: false };
    }
  }

  return best;
}

export const LEGACY_SYNC_COLLECTION = 'app.bluesky.client.lastViewed';
export const SYNC_COLLECTION = 'app.netlify.bluesky-pwa.lastViewed';
export const SYNC_RKEY = 'self';

const appView = 'did:web:api.bsky.app%23bsky_appview';

export const OAUTH_SCOPE = [
  'atproto',
  'repo:app.bsky.feed.like?action=create&action=delete',
  'repo:app.bsky.graph.follow?action=create&action=delete',
  `repo:${SYNC_COLLECTION}?action=create&action=update`,
  ...['app.bsky.feed.getTimeline', 'app.bsky.feed.getPostThread', 'app.bsky.actor.getProfile'].map(
    (method) => `rpc:${method}?aud=${appView}`,
  ),
].join(' ');

export function clientMetadata(origin) {
  return {
    client_id: `${origin}/oauth-client-metadata.json`,
    client_name: 'Bluesky PWA',
    client_uri: origin,
    redirect_uris: [`${origin}/`],
    scope: OAUTH_SCOPE,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    application_type: 'web',
    dpop_bound_access_tokens: true,
  };
}

export function checkpointKey(did) {
  return `bsky_read_checkpoint:${did}`;
}

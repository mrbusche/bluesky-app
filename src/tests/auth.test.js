import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import { checkpointKey, OAUTH_SCOPE } from '../lib/oauth.js';

const mocks = vi.hoisted(() => ({
  init: vi.fn(),
  signInRedirect: vi.fn(),
  getProfile: vi.fn(),
  client: vi.fn(),
}));

vi.mock('@atproto/oauth-client-browser', () => ({
  BrowserOAuthClient: class {
    constructor(options) {
      mocks.client(options);
    }
    init = mocks.init;
    signInRedirect = mocks.signInRedirect;
    static load = vi.fn(async (options) => new this(options));
  },
}));
vi.mock('@atproto/api', () => ({
  Agent: class {
    getProfile = mocks.getProfile;
  },
}));

describe('OAuth authentication', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    localStorage.clear();
    mocks.getProfile.mockResolvedValue({ data: { handle: 'me.test' } });
  });

  function oauthSession(did = 'did:example:me', scope = OAUTH_SCOPE) {
    return { sub: did, getTokenInfo: vi.fn().mockResolvedValue({ scope }) };
  }

  it('restores an OAuth session and migrates a matching legacy checkpoint', async () => {
    localStorage.setItem('blueskySession', JSON.stringify({ did: 'did:example:me' }));
    localStorage.setItem('bsky_read_checkpoint', JSON.stringify({ anchors: [], savedAt: 12 }));
    mocks.init.mockResolvedValue({ session: oauthSession() });
    const { auth } = await import('../lib/auth.svelte.js');
    await Promise.all([auth.init(), auth.init()]);
    expect(mocks.init).toHaveBeenCalledTimes(1);
    expect(auth.session).toEqual({ did: 'did:example:me', handle: 'me.test' });
    expect(JSON.parse(localStorage.getItem(checkpointKey('did:example:me'))).savedAt).toBe(12);
    expect(localStorage.getItem('blueskySession')).toBeNull();
  });

  it('does not migrate a different account checkpoint', async () => {
    localStorage.setItem('blueskySession', JSON.stringify({ did: 'did:example:other' }));
    localStorage.setItem('bsky_read_checkpoint', JSON.stringify({ anchors: [], savedAt: 12 }));
    mocks.init.mockResolvedValue({ session: oauthSession() });
    const { auth } = await import('../lib/auth.svelte.js');
    await auth.init();
    expect(localStorage.getItem(checkpointKey('did:example:me'))).toBeNull();
    expect(JSON.parse(localStorage.getItem(checkpointKey('did:example:other'))).savedAt).toBe(12);
  });

  it('keeps the newest local checkpoint for the legacy account', async () => {
    localStorage.setItem('blueskySession', JSON.stringify({ did: 'did:example:me' }));
    localStorage.setItem('bsky_read_checkpoint', JSON.stringify({ anchors: [], savedAt: 12 }));
    localStorage.setItem(checkpointKey('did:example:me'), JSON.stringify({ anchors: [], savedAt: 3 }));
    mocks.init.mockResolvedValue({ session: oauthSession() });
    const { auth } = await import('../lib/auth.svelte.js');
    await auth.init();
    expect(JSON.parse(localStorage.getItem(checkpointKey('did:example:me'))).savedAt).toBe(12);
  });

  it('rejects sessions missing required permissions', async () => {
    mocks.init.mockResolvedValue({ session: oauthSession('did:example:me', 'atproto') });
    const { auth } = await import('../lib/auth.svelte.js');
    await auth.init();
    expect(auth.session).toBeNull();
    expect(auth.error).toMatch(/permissions/i);
  });
});

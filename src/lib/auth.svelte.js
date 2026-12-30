import { Agent } from '@atproto/api';
import { BrowserOAuthClient } from '@atproto/oauth-client-browser';

import { SESSION_KEY } from './constants.js';
import { checkpointKey, clientMetadata, OAUTH_SCOPE } from './oauth.js';

class AuthState {
  agent = $state(null);
  session = $state(null);
  isLoading = $state(true);
  error = $state(null);
  client = null;
  initPromise = null;

  async init() {
    if (!this.initPromise) this.initPromise = this.initialize();
    return this.initPromise;
  }

  async initialize() {
    this.isLoading = true;
    try {
      const { origin, hostname, port } = window.location;
      const options = {
        handleResolver: 'https://bsky.social',
        onSessionDeleted: (did) => {
          if (this.session?.did === did) {
            this.agent = null;
            this.session = null;
            this.error = 'Your session expired. Please log in again.';
          }
        },
      };
      if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') {
        const redirect = `http://127.0.0.1${port ? `:${port}` : ''}/`;
        const params = new URLSearchParams({ redirect_uri: redirect, scope: OAUTH_SCOPE });
        this.client = await BrowserOAuthClient.load({ ...options, clientId: `http://localhost?${params}` });
      } else {
        this.client = new BrowserOAuthClient({ ...options, clientMetadata: clientMetadata(origin) });
      }

      const result = await this.client.init();
      if (result?.session) await this.useSession(result.session);
    } catch (error) {
      console.error('OAuth initialization failed:', error);
      this.error = error.message || 'Could not restore your login. Please try again.';
    } finally {
      this.isLoading = false;
    }
  }

  async useSession(session) {
    const info = await session.getTokenInfo();
    const granted = new Set(info.scope.split(' '));
    if (OAUTH_SCOPE.split(' ').some((scope) => !granted.has(scope))) {
      throw new Error('Required permissions were not granted. Please log in and approve all permissions.');
    }
    const agent = new Agent(session);
    this.migrateLegacyCheckpoint();
    this.agent = agent;
    this.session = { did: session.sub };
    localStorage.removeItem(SESSION_KEY);
    try {
      const profile = await agent.getProfile({ actor: session.sub });
      if (this.session?.did === session.sub) this.session = { did: session.sub, handle: profile.data.handle };
    } catch (error) {
      console.warn('Could not load your profile:', error);
    }
  }

  migrateLegacyCheckpoint() {
    let legacyDid;
    try {
      legacyDid = JSON.parse(localStorage.getItem(SESSION_KEY))?.did;
    } catch {
      // An unreadable legacy session cannot establish checkpoint ownership.
    }
    const oldKeys = ['bsky_read_checkpoint', 'blueskyLastViewedPostTimestamp', 'blueskyLastViewedPostUri'];
    if (typeof legacyDid === 'string') {
      let legacyCheckpoint;
      try {
        legacyCheckpoint = JSON.parse(localStorage.getItem(oldKeys[0]));
      } catch {
        // Fall back to the older URI and timestamp format.
      }
      if (!legacyCheckpoint || !Number.isFinite(legacyCheckpoint.savedAt)) {
        const uri = localStorage.getItem(oldKeys[2]);
        const timestamp = Number(localStorage.getItem(oldKeys[1]));
        if (uri || timestamp) {
          legacyCheckpoint = { anchors: uri ? [{ key: uri }] : [], targetSortAt: timestamp, savedAt: 0, legacy: true };
        }
      }
      let currentCheckpoint;
      try {
        currentCheckpoint = JSON.parse(localStorage.getItem(checkpointKey(legacyDid)));
      } catch {
        // A valid legacy checkpoint can replace an unreadable one.
      }
      if (
        legacyCheckpoint &&
        Number.isFinite(legacyCheckpoint.savedAt) &&
        (!Number.isFinite(currentCheckpoint?.savedAt) || legacyCheckpoint.savedAt > currentCheckpoint.savedAt)
      ) {
        localStorage.setItem(checkpointKey(legacyDid), JSON.stringify(legacyCheckpoint));
      }
      for (const key of oldKeys) localStorage.removeItem(key);
    }
  }

  async login(identifier) {
    this.error = null;
    try {
      await this.init();
      if (!this.client) throw new Error('OAuth is unavailable. Please reload and try again.');
      await this.client.signInRedirect(identifier);
    } catch (error) {
      console.error('Login error:', error);
      this.error = error.message || 'Login failed';
      return { success: false, error: this.error };
    }
  }

  async logout() {
    const did = this.session?.did;
    this.session = null;
    this.agent = null;
    try {
      if (did) await this.client?.revoke(did);
    } catch (error) {
      console.warn('Could not revoke the OAuth session:', error);
    }
    window.location.reload();
  }
}

export const auth = new AuthState();

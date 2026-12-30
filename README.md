# bluesky-app

https://bluesky-pwa.netlify.app/

A Blueksy PWA Client where your place in the timeline is retained.

## Sign-in and sync

Sign in with a handle and authorize the app at your account provider. Existing app-password sessions cannot be converted, so users must sign in again. The app requests permissions for timeline, profile and thread reads, likes, follows, and its own sync record.

Timeline checkpoints are public records in `app.netlify.bluesky-pwa.lastViewed`; do not store secrets in them. The app also reads the former `app.bluesky.client.lastViewed` record and restores the newest checkpoint. Older versions only write the former record, so mixed-version devices reconcile when this app next starts.

The browser OAuth client stores its sessions in IndexedDB and may require periodic reauthorization. Production and preview deployments serve OAuth client metadata at `/oauth-client-metadata.json` for their own HTTPS origin. Local development uses the OAuth localhost client and redirects to `127.0.0.1`; localhost support depends on the account provider. Handle resolution uses `bsky.social`, which receives the handle and client IP.

## Development

### Running Tests

**Unit Tests:**

```bash
npm test
```

**Integration Tests (E2E with Playwright):**

```bash
npm run test:e2e
```

See [tests/README.md](tests/README.md) for more information about running integration tests.

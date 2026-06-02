# Frontend public assets

Files in `frontend/public/` are served verbatim from the web root (e.g.
`https://<deploy-domain>/tonconnect-manifest.json`). They are static — JSON here
cannot contain comments, so this README documents the parts that need attention
before a production deploy.

## `tonconnect-manifest.json`

The TON Connect manifest the wallet fetches when a user taps "Connect wallet"
(referenced by `manifestUrl` in `src/main.tsx` via `TONCONNECT_MANIFEST` in
`src/api/config.ts`).

### You MUST replace the placeholder domain

The committed file uses the placeholder **`https://app.aurum.example`**. Before
deploying, replace every occurrence with your real, public, HTTPS deploy domain.

```json
{
  "url": "https://app.aurum.example",
  "name": "AURUM",
  "iconUrl": "https://app.aurum.example/icon.png",
  "termsOfUseUrl": "https://app.aurum.example/terms",
  "privacyPolicyUrl": "https://app.aurum.example/privacy"
}
```

Requirements (per the TON Connect spec):

- **`url`** must be the absolute, HTTPS origin where the Mini App is served and
  **must match the deploy domain** the wallet sees (the origin that loaded the
  app). A mismatch — or a leftover `http://localhost:...` — makes wallets reject
  the connection.
- **`iconUrl`** must be an absolute HTTPS URL to a square PNG (see below). It
  points at `/icon.png` on the same domain.
- `termsOfUseUrl` / `privacyPolicyUrl` are optional but recommended; point them
  at real pages or remove the keys.

Keep `VITE_TONCONNECT_MANIFEST` (root `.env.example`) pointing at
`/tonconnect-manifest.json` so the app loads this file from its own origin.

> Do not delete this manifest — TON Connect cannot initialise without it.

## Required icon: `icon.png`

`iconUrl` references **`/icon.png`**, which must exist at the web root in
production. Provide a square PNG of **at least 180×180 px** (256×256 or 512×512
recommended for crisp rendering across wallets). Add the real `icon.png` to this
directory (or have your build/deploy pipeline place it at the web root) before
shipping; it is intentionally not committed as a binary placeholder.

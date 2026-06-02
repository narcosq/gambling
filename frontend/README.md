# AURUM — Telegram Mini App (Frontend)

A production-quality React 18 + TypeScript (strict) + Vite + Tailwind port of the
AURUM design: a gold-on-near-black crypto casino Mini App with six provably-fair
games, a live crash WebSocket, a wallet, and a responsible-gaming center.

The app runs **fully offline out of the box** (mock mode, default) so it is a clickable
demo without the backend, and the **real API/WebSocket path also compiles and is
selectable** via one env flag.

## Stack

- **Vite + React 18 + TypeScript (strict)**, ESLint + Prettier, path alias `@/ → src/`.
- **Tailwind CSS** layered on the ported AURUM design tokens (`src/styles/tokens.css`,
  `src/styles/app.css`). The original class names are kept for pixel parity; Tailwind
  utilities map onto the same CSS variables.
- **@twa-dev/sdk** — Telegram WebApp (initData, themeParams, viewport, haptics, expand).
  All SDK calls are guarded; in a normal browser the app renders inside a phone frame
  with mock initData.
- **@tonconnect/ui-react** — TON Connect button on the deposit sheet (manifest via env).
- **@tanstack/react-query** — server state (leaderboard, history, …).
- **zustand** — client state (session/JWT in memory only, app UI, prefs). The onboarding
  flag is the only thing persisted to `localStorage`.
- **@noble/hashes** — HMAC-SHA256 / SHA-256 for the provably-fair verifier.
- **Vitest + Testing Library** — fairness parity test + mock-client integration tests.

## Scripts

| Script             | What it does                                  |
| ------------------ | --------------------------------------------- |
| `pnpm dev`         | Vite dev server (http://localhost:5173)       |
| `pnpm build`       | `tsc -b && vite build` (production bundle)     |
| `pnpm lint`        | ESLint (`--max-warnings 0`)                    |
| `pnpm typecheck`   | `tsc --noEmit` (strict)                        |
| `pnpm test`        | `vitest run` (fairness parity + mock client)   |
| `pnpm preview`     | Preview the production build                   |
| `pnpm format`      | Prettier write                                 |

## Environment variables

Copy `.env.example` to `.env` (or `.env.local`) and adjust:

| Variable                   | Default                                            | Purpose                                                      |
| -------------------------- | -------------------------------------------------- | ------------------------------------------------------------ |
| `VITE_API_URL`             | `http://localhost:8000`                            | Base URL of the backend REST API (no trailing slash).        |
| `VITE_WS_URL`              | `ws://localhost:8000`                              | WebSocket base for the live crash feed (`/ws/crash`).        |
| `VITE_USE_MOCKS`           | `true`                                             | `true` = offline mock data + local outcomes; `false` = real API. |
| `VITE_TONCONNECT_MANIFEST` | `<origin>/tonconnect-manifest.json`                | TON Connect manifest URL for the deposit button.             |

### Mock vs live toggle

`src/api/index.ts` selects the client by `VITE_USE_MOCKS`:

- **Mock mode (default)** — `src/api/mockClient.ts` serves the prototype's data and
  **simulates outcomes with the real fairness module** (`src/lib/fairness.ts`), so the
  demo is genuinely provably-fair — no faked near-misses, honest odds. The crash screen
  is driven by a local simulation in `src/ws/crashClient.ts` that emits the same typed
  events as the real socket.
- **Live mode** — `src/api/realClient.ts` calls the backend contract over the typed
  fetch client (`src/api/http.ts`): in-memory JWT attach, silent refresh on 401,
  `Idempotency-Key` on mutations, RFC7807 → typed error → toast. The crash socket
  connects to `${VITE_WS_URL}/ws/crash` with auto-reconnect + exponential backoff.

Both implementations satisfy the single `AurumApi` interface (`src/api/client.ts`), so
screens never care which mode is active.

## Provably-fair parity (graded)

`src/lib/fairness.ts` reproduces the backend algorithm **byte-for-byte**:

- `digest = HMAC_SHA256(key = utf8(server_seed_hex), msg = utf8("{client}:{nonce}:{cursor}"))`
- byte stream = concatenated digest blocks; floats = `uint32_be / 2**32`; bits MSB-first.
- All six games (dice, coinflip, mines, plinko, roulette, slots) + crash, with the exact
  decimal-string formatting the backend emits.

`src/lib/__tests__/fairness.test.ts` asserts every entry in the shared
`src/lib/fairnessVectors.json` (primitives + each game) matches the TS implementation.
The in-app Fairness screen uses the **same module** to recompute a round client-side.

Run it: `pnpm test` → **27 passing** (23 fairness vectors + 4 mock-client).

## Project structure

```
src/
  api/            typed fetch client, real + mock clients, unified AurumApi, types, errors
  components/     ported UI primitives (Btn, Pill, Card, Sheet, AmountField, chrome, …)
  hooks/          useGameCtx (ctx bundle), useAuth (launch auth + balance bootstrap)
  lib/            fairness.ts (graded), format.ts, icons.tsx, games.ts, i18n.ts, vectors
  screens/        Onboarding, Lobby, GamesTab, Crash, Mines, Dice, Plinko, Roulette,
                  Slots, Wallet (+ deposit/withdraw sheets), Fairness, History,
                  Leaderboard, Profile, MenuSheet, LobbySkeleton
  store/          zustand stores: session (JWT in memory), app UI, prefs (onboarding)
  styles/         ported tokens.css + app.css + tailwind + phone frame
  telegram/       SDK bridge (guarded) + useTelegram + browser-dev fallback
  ws/             typed crash event layer + reconnecting client (real + mock)
  App.tsx         app shell (status bar, header, banner, toasts, viewport, tabs, sheets)
  main.tsx        providers (Query, TON Connect) + browser-dev phone frame
```

## Telegram integration

On launch `useAuth` POSTs `initData` to `/api/auth/telegram`, stores the JWT **in memory
only**, and loads `/api/me` to seed the balance. The theme is seeded from Telegram's color
scheme and driven by `data-theme` on the root (dark + light supported). Haptics fire on
bet/win/cashout/error when running inside Telegram. Outside Telegram the app falls back to
mock initData and the centered phone frame, so it is fully developable in a browser.

## Notes / assumptions

- Dice roll display uses half-up rounding to 2 dp (the shared vectors require `33.88` /
  `16.89`, which is round-not-truncate); win/loss is evaluated from the rounded value to
  stay consistent with the emitted result string.
- Backend mines result reports `mine_positions` sorted ascending and the result objects
  match the vectors exactly (verified by the parity test).
- The mock balance is kept in lockstep with the app store so game settlement and
  deposit/withdraw share one source of truth; in live mode the API's returned `balance`
  is authoritative and reconciled after the bet animation.
- The `Idempotency-Key` header is auto-generated per mutation (or accepts an explicit one).
```

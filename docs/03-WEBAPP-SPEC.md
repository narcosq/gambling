# 03 — WEB APP SPEC (Telegram Mini App)

React + TypeScript + Vite Mini App. Mobile‑first (Mini Apps are phone‑sized). Implement
the visual design produced from `04-CLAUDE-DESIGN-PROMPT.md`. Follow `CLAUDE.md` for
stack and the frontend gate.

---

## Foundations

- **Vite + React 18 + TS strict.** Path aliases, ESLint + Prettier, `typecheck` script.
- **Telegram WebApp SDK** (`@twa-dev/sdk`): read `initData`, `themeParams`,
  `viewportHeight`, `safeAreaInset`; use `MainButton`, `BackButton`,
  `HapticFeedback`, `showPopup`, `expand()`, `disableVerticalSwipes()`.
- **Theming:** map Telegram `themeParams` → CSS variables → Tailwind tokens so the app
  honors the user's Telegram light/dark theme while keeping the casino's own accent
  system. Respect safe‑area insets.
- **Auth:** on launch, POST `initData` to `/api/auth/telegram`, store the JWT in memory
  (not localStorage), attach to all requests; silent refresh on 401.
- **Server state:** TanStack Query (balances, history, leaderboard, wallet) with
  optimistic updates for bets and invalidation on settle.
- **Client state:** Zustand for session, active game, bet panel, sound/haptics prefs.
- **Realtime:** a single WebSocket client for `/ws/crash` with auto‑reconnect, backoff,
  and a typed event layer.
- **Routing:** lobby → game screens → wallet → fairness → profile/RG.
- **i18n‑ready** (strings centralized) even if shipping one language.

## Screens

1. **Onboarding / age gate** (first launch): fairness explainer + "I am 18+"
   acknowledgement; gate to lobby.
2. **Lobby** — balance header (USDT, deposit/withdraw CTAs), game grid cards with
   thumbnails + RTP badge, "live" crash widget, leaderboard teaser, recent wins ticker.
3. **Game screens** (one each):
   - **Dice** — slider for target, over/under toggle, payout/win‑chance readout, animated
     roll, result + verify link.
   - **Coinflip** — heads/tails, flip animation, streak tracker.
   - **Mines** — NxN grid, mine count selector, per‑pick multiplier, cash‑out button,
     reveal animation, bust reveal of full board.
   - **Plinko** — canvas/physics ball drop, rows + risk selector, bucket multipliers,
     ball trail.
   - **Roulette** — European wheel, chip placement on a bet board, spin animation,
     payout resolution.
   - **Slots** — 3×5 reels with easing stop, paytable modal, payline highlights, win
     celebration.
   - **Crash** — live rising multiplier curve (canvas), bet + auto‑cashout input, cash‑out
     button that updates with the live multiplier, live players list with their cashouts,
     round history bar of past crash points.
4. **Bet panel** (shared component) — amount with ½/2×/max, balance check, min/max
   clamps, RG‑limit awareness, haptic on bet.
5. **Wallet** — deposit sheet (hot‑wallet address + memo with copy + QR, or TON Connect
   "Deposit" button), withdraw sheet (address, amount, fee, confirm), transaction list
   with statuses & confirmations, TON Connect wallet link state.
6. **Fairness verifier** — shows active server‑seed hash, client seed (editable), nonce;
   "rotate & reveal" flow; an in‑app **verify** form that recomputes a past round's
   outcome client‑side from revealed seeds and shows it matches (uses the shared
   algorithm + test vectors from the backend — parity is mandatory).
7. **History** — per‑game round list with bet, multiplier, payout, and a verify shortcut.
8. **Leaderboard** — toggle window (day/week/all) × metric (profit/wager).
9. **Profile / Responsible gaming** — set deposit/loss/wager/session limits, enable
   self‑exclusion/cool‑off, reality‑check reminder preference, referral link & stats.

## Crash realtime contract (client side)

- Connect on entering the crash screen; subscribe to `round_state` / `tick` /
  `round_result`.
- `place_bet` only during the betting window; reflect `bet_accepted`.
- Cash‑out sends `cashout`; the **server** returns the locked multiplier & payout — the
  UI must never compute the user's own payout authoritatively, only display the live
  multiplier for feedback.
- Render the curve from server ticks; on disconnect, show "reconnecting" and reconcile
  state on `round_state` resync.

## UX / polish requirements

- 60fps game animations; offload heavy rendering to canvas/PixiJS, not React re‑renders.
- Haptics on bet, win, cashout, and errors; sound toggle (default off, respect Telegram).
- Honest feedback: never fake near‑misses on losses; show real odds and RTP.
- Loading skeletons, empty states, and clear error toasts (typed errors from the API).
- Accessible tap targets, reduced‑motion support, and graceful behavior on slow networks.

## Frontend gate (per `CLAUDE.md`)

```
pnpm -C webapp lint
pnpm -C webapp typecheck
pnpm -C webapp build
```

Plus: the fairness verifier reproduces backend outcomes for the shared test vectors
(a small jest/vitest test importing the same vector file).

## Task list (mirror into PROGRESS.md)

**P7 Mini App**
- [ ] P7.1 Vite/TS/Tailwind setup, theme‑param → token bridge, safe‑area handling
- [ ] P7.2 SDK init, initData auth, query/ws clients, error + toast layer
- [ ] P7.3 App shell: balance header, nav, age gate/onboarding
- [ ] P7.4 Lobby + game grid + live/recent‑wins widgets
- [ ] P7.5 Shared bet panel (clamps, RG awareness, haptics)
- [ ] P7.6 Dice, Coinflip, Roulette, Slots screens
- [ ] P7.7 Mines screen (stateful reveal/cashout)
- [ ] P7.8 Plinko (canvas physics)
- [ ] P7.9 Crash screen (curve, ws, auto‑cashout, live players, history bar)
- [ ] P7.10 Wallet (deposit memo+QR / TON Connect, withdraw, tx list)
- [ ] P7.11 Fairness verifier (client‑side verify against vectors) + history
- [ ] P7.12 Leaderboard + profile/RG center + referral

# 01 — PRODUCT BRIEF (the TZ)

## Context

This is a **test assignment** for a senior backend / full‑stack role at a major web3
company. The brief is to ship a **Telegram Mini App casino** with native **TON / USDT**
crypto rails. It is evaluated as a portfolio piece: correctness of the money system,
honesty of the game fairness, code quality, and product polish all count more than
feature count. Build the smaller scope *excellently* rather than the larger scope
sloppily — but the agreed scope below is the full target.

## Product in one sentence

A Telegram‑native crypto casino where a user opens the Mini App, connects a TON wallet
or deposits USDT, plays provably‑fair games, and withdraws winnings back on‑chain — with
real responsible‑gaming controls.

## Users & top‑level flows

**Player**
1. Opens bot → taps "Play" → Mini App launches; first launch shows age‑gate + fairness
   explainer.
2. Deposits USDT (TON) by sending to a hot wallet with a unique comment/memo, or via
   TON Connect; balance credits after confirmations.
3. Picks a game, sets a bet, plays; provably‑fair outcome is shown and verifiable.
4. Views history, leaderboard, sets personal limits, requests a withdrawal.
5. Gets bot notifications for big wins, completed withdrawals, and reality‑checks.

**Operator/admin** (lightweight)
- Reviews flagged withdrawals, sees house P&L from the ledger, toggles games, sets
  global limits and house edges.

## Game catalog (all provably fair)

For each game the spec must define: input bet schema, RNG→outcome mapping from the
committed seed, payout table, **house edge / RTP**, and limits (min/max bet).

| Game | Type | Core mechanic | Notes |
|---|---|---|---|
| **Dice** | instant | Roll 0–99.99; bet over/under a target | Multiplier from win chance × (1 − edge). |
| **Coinflip** | instant | Heads/tails, ~1.98× | Simplest; good first integration test. |
| **Mines** | stateful | NxN grid, pick safe tiles, avoid M mines, cash out anytime | Multiplier grows per safe pick; classic. |
| **Plinko** | instant | Ball through pegs into multiplier buckets | Rows + risk level change variance; render with physics on canvas. |
| **Roulette** | instant | European single‑zero; inside/outside bets | Standard payouts; multiple simultaneous bets. |
| **Slots** | instant | 3×5 reels, configurable paytable + lines | Weighted reels; deterministic from seed; show paylines. |
| **Crash** | realtime, multiplayer | Shared rising multiplier, cash out before it crashes | The showpiece: WebSocket, auto‑cashout, live player list. |

All outcomes derive from `HMAC‑SHA256(server_seed, "{client_seed}:{nonce}")`. Crash uses
a per‑round server seed with a published hash chain so the whole history is auditable.

## Web3 / money flows (TON + USDT jetton)

- **Currency:** USDT (jetton) on TON as the primary balance unit; internal accounting
  in `Decimal`, 6 dp display, full precision in ledger.
- **Deposit:** the app shows the operator hot‑wallet address + a unique per‑user
  **comment/memo**. The deposit watcher matches incoming jetton transfers by memo,
  waits for N confirmations, then credits the user via a ledger transaction. Also
  support TON Connect "send transaction" for a smoother path.
- **Withdrawal:** user enters a TON address + amount; system checks balance and limits,
  reserves funds in the ledger, signs & broadcasts a jetton transfer from the hot
  wallet, tracks confirmations, and finalizes. Amounts above a threshold go to a manual
  review queue. Failures refund the reservation.
- **Fairness of accounting:** house edge accrues to a house ledger account; you can
  reconstruct platform P&L purely from ledger entries. On‑chain hot‑wallet balance and
  the sum of user balances must reconcile (a reconciliation check is part of Phase 8).

## Functional requirements

- Telegram `initData` authentication (HMAC validation, freshness check) → app session.
- Atomic, idempotent bet→settle for every game; no path can credit twice or lose funds.
- Realtime crash feed with sub‑200ms tick cadence and correct settlement under
  concurrency.
- Per‑user provably‑fair seed pair with rotation + post‑rotation reveal for verification.
- Deposit/withdrawal lifecycle with confirmations, retries, and an audit trail.
- History, leaderboard (by profit/wager, time‑windowed), referral attribution.
- Responsible‑gaming center: deposit/loss/wager/session limits, self‑exclusion,
  reality‑check reminders, age gate.

## Non‑functional requirements

- **Correctness first:** money and fairness logic covered by property/known‑answer
  tests. No `float` in money paths.
- **Performance:** REST p95 < 150ms (excl. chain I/O); crash engine sustains the target
  concurrent players in the load test.
- **Reliability:** financial side effects via outbox; workers idempotent and
  crash‑safe; graceful shutdown; zero‑downtime migrations.
- **Security:** see `02` → Security. Secrets out of code; hot/cold separation in design;
  rate limiting; signed sessions; input validation everywhere.
- **Observability:** structured logs with correlation IDs, Sentry, Prometheus metrics
  (bets, GGR, deposit/withdraw latency, crash round duration), health/readiness probes.
- **DX:** `docker compose up` brings the whole system up locally against TON testnet or
  a fake chain; one command runs the full test suite.

## Out of scope (state explicitly, don't silently skip)

Fiat on‑ramp, multi‑currency FX, full KYC vendor integration, native mobile apps,
licensing/legal jurisdiction logic. Leave clean extension points (ports) for these.

## Acceptance criteria (the assignment is "done" when…)

1. `docker compose up` runs bot + API + workers + Mini App; a fresh user can be created.
2. A deposit (testnet or fake chain) credits the balance through the ledger, idempotently.
3. Each of the 7 games is playable end‑to‑end with a correct, **independently
   verifiable** outcome (a documented manual verification reproduces the result).
4. A withdrawal reserves, broadcasts, and finalizes; balance and ledger stay consistent.
5. Responsible‑gaming limits and self‑exclusion actually block the relevant actions.
6. Full gate green: `ruff`, `mypy --strict`, `pytest` (coverage thresholds), frontend
   `build`/`typecheck`, images build, CI passes.
7. `README.md` explains how to run, how to verify fairness by hand, and the key design
   trade‑offs.

## Evaluation lens (what a senior reviewer at a web3 firm looks for)

Prioritize these — they are the difference between "junior demo" and "hire":

- **A real double‑entry ledger** instead of a mutable `balance` column. This is the
  single strongest signal in a money product.
- **Provably fair that actually verifies.** Test vectors + a frontend verifier that
  recomputes the outcome from revealed seeds.
- **Idempotency & concurrency safety** demonstrated by tests (replay, race on cashout,
  double‑confirm deposit).
- **Clean boundaries:** domain logic with no framework imports; chain access behind a
  port with a fake; use cases own transactions.
- **Honest fairness & responsible gaming** baked in, not bolted on.
- **Operability:** logs, metrics, reconciliation, graceful failure, a README that
  reads like it was written by someone who has run systems in production.
- **Tasteful realtime engineering** in the crash game (authoritative server, no
  client‑trusted outcomes).

If a trade‑off is forced, choose the option that protects user funds and verifiability.

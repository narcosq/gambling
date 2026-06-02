# PROGRESS

Status board for the AURUM build. Gates: `ruff format --check`, `ruff check`,
`mypy --strict`, `pytest` (coverage ≥90% domain / ≥85% application), frontend
`lint`/`typecheck`/`test`/`build`, image builds. **All green.**

## Assumptions (decisions made where the spec was open)
- **Repo layout** uses `frontend/` (as scaffolded) rather than the docs' `webapp/`.
  Frontend gate is `pnpm -C frontend …`.
- **Fairness algorithm** (canonical, shared with the frontend verifier):
  `HMAC_SHA256(key=utf8(server_seed_hex), msg="{client}:{nonce}:{cursor}")`; a
  uniform float is `uint32_be(bytes[0:4]) / 2**32`. Crash uses the 52-bit
  `floor((100·2^52 − h)/(2^52 − h))/100` construction → `P(crash ≥ k)=99/(100k−1)`
  (1% edge). Pinned by `backend/tests/data/fairness_vectors.json`, reproduced
  byte-for-byte by the frontend (23/23 parity vectors pass).
- **Per-game published house edge:** dice 1%, coinflip 1% (1.98×), mines 1%,
  roulette 2.70% (single-zero), crash 1%; plinko & slots edges are encoded in the
  paytables — measured RTP: plinko 0.95–0.99 per (rows,risk), slots ≈ 0.97. The
  design mockup's 10/12-row plinko tables were unbalanced and were replaced with
  fair ones.
- **Ledger sign convention:** `HOT_WALLET` is the settlement/contra account; its
  balance equals −(on-chain custody). So `Σ(all accounts) == 0` always and GGR =
  balance(HOUSE), total platform revenue = HOUSE + FEES.
- **TON adapter** defaults to a deterministic in-memory **fake** (`AURUM_TON_NETWORK=fake`)
  so the whole system runs/tests without credentials. A TON Center HTTP adapter
  (testnet) sits behind the same port; jetton signing is isolated behind the
  optional `ton` extra and refuses to broadcast without a configured mnemonic
  (funds stay reserved/refundable, never lost).
- **Dev auth:** in local/dev (`AURUM_ALLOW_INSECURE_TELEGRAM_AUTH=true`, non-prod)
  the Mini App's unsigned browser-dev initData is accepted; prod enforces the full
  Telegram HMAC + freshness spec.
- **Tests:** domain = unit/property/known-answer; application/use-cases = in-memory
  fakes (idempotency, concurrency, mines races, withdrawal refund, RG) + an e2e
  happy path. Real-Postgres integration is provided behind the `integration`
  marker (skipped when no DB) — see "what's partial" below.
- **Schema baseline migration** materialises the full ORM metadata (reversible);
  subsequent changes use Alembic autogenerate.

## Phases
- [x] P0 Foundation — backend (uv, ruff, mypy strict), frontend (Vite/TS/Tailwind),
  docker-compose, `.env.example`, CI, this file.
- [x] P1 Domain core
  - [x] P1.1 `Money` value object + property tests (coverage 94%)
  - [x] P1.2 Double-entry ledger + zero-sum invariant + projection + tests (90%)
  - [x] P1.3 Fairness core (HMAC, commitment, rotation) + known-answer tests (98%)
  - [x] P1.4 Game math: dice, coinflip, mines, plinko, roulette, slots, crash + vectors
- [x] P2 Skeleton/auth/balances — settings, DI, structlog, error mapping; SQLAlchemy
  models + Alembic migration; initData→JWT(+refresh); `GET /api/me` + signup bonus.
- [x] P3 Instant games — generic bet→settle (idempotent, FOR UPDATE, non-negative
  guard); dice/coinflip/roulette/plinko/slots endpoints; mines stateful + race tests.
- [x] P4 Crash — authoritative engine (seed-chain, tick, settlement, auto-cashout),
  WS endpoint + Redis pub/sub + cashout command channel; deterministic engine tests.
- [x] P5 Wallet — TON port + fake + TON Center adapter; deposit watcher (memo match,
  confirmations, idempotent credit, under-confirmed/duplicate handled); withdrawal
  processor (reserve/broadcast/finalize/refund + review threshold + daily budget);
  TON Connect challenge/verify.
- [x] P6 Bot — aiogram 3 handlers: /start (+referral), menu, Mini App button,
  balance/help; outbox-driven notifications (wins, deposits, withdrawals, RG).
- [x] P7 Mini App — full AURUM design port; theme bridge; initData auth; TanStack
  Query + Zustand; crash WS client; all screens; shared bet panel; deposit/withdraw
  sheets; TON Connect; **client-side fairness verifier with vector parity test**.
- [x] P8 Hardening — RG limits + self-exclusion enforced across bet/deposit paths;
  rate limiting + idempotency middleware + audit log; metrics + health/readiness +
  reconciliation job; admin endpoints (review queue, approve/reject, P&L).
- [x] P9 Delivery — e2e happy path (auth→deposit→play every game→withdraw); README
  (run, verify fairness by hand, mermaid architecture, trade-offs); full gate green.

## What's partial / extension points (stated honestly)
- **Real on-chain signing** is stubbed behind the TON port (`_signer.py`): the
  testnet adapter polls/credits but `send_jetton` refuses without a real mnemonic.
  The fake chain exercises the full deposit/withdraw lifecycle in tests.
- **Crash WS load test** target is documented in the README; a scripted load
  harness is left as an extension.
- **Session-time RG limit** is surfaced and tracked but not hard-enforced (the
  deposit/loss/wager limits and self-exclusion are enforced and block actions).
- **Real-PG integration tests** use the same repos the app runs on; they are
  marked `integration` and skip without a database. The fakes mirror the repos'
  invariants (atomic post, idempotency, non-negative guard).

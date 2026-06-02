# 00 — ORCHESTRATION (read this first)

This file tells an autonomous coding agent **how** to build the project and **in what
order**. The "what" is in `01`–`04`. The rules of engagement and quality bar are in
`CLAUDE.md`. Read `CLAUDE.md`, then this, then proceed.

## How to use these documents

1. Read `CLAUDE.md` (conventions, golden rules, autonomy contract, the gate).
2. Read `01-PRODUCT-BRIEF.md` end‑to‑end so you hold the whole product in your head.
3. Skim `02-BACKEND-SPEC.md` and `03-WEBAPP-SPEC.md` for structure; read each phase's
   relevant section in full when you reach it.
4. Hand `04-CLAUDE-DESIGN-PROMPT.md` to the design tool **before** Phase 7 (frontend
   UI build) so visuals exist when you wire screens.
5. Work the phases below top to bottom. After each phase, run the gate, update
   `PROGRESS.md`, commit, and continue **without pausing**.

## Repository layout you will create

```
.
├── CLAUDE.md                  # already provided
├── PROGRESS.md                # you create & maintain (Phase 0)
├── README.md                  # you write (Phase 9): how to run everything
├── docker-compose.yml
├── .env.example
├── .github/workflows/ci.yml
├── backend/
│   ├── pyproject.toml         # uv-managed
│   ├── alembic/
│   └── src/app/
│       ├── domain/            # entities, value objects, game math, ledger rules
│       ├── application/       # use cases + ports (Protocols)
│       ├── infrastructure/    # sqlalchemy, redis, ton, outbox, config
│       └── presentation/      # fastapi routers, ws, aiogram handlers
│   └── tests/                 # unit, property (hypothesis), integration (testcontainers), e2e
└── webapp/                    # React + TS + Vite Mini App
    └── src/
```

## Phase plan

Each phase lists its goal, the spec section to follow, and the **gate** (see `CLAUDE.md`
§4). Do not advance with a red gate. Mark every task in `PROGRESS.md`.

### Phase 0 — Foundation
- Scaffold `backend/` (uv, `pyproject.toml`, ruff, mypy strict, pre-commit) and
  `webapp/` (Vite + TS + Tailwind).
- `docker-compose.yml` with: postgres, redis, api, bot, worker, webapp (dev).
- `.env.example` listing **every** variable (DB, Redis, bot token, TON RPC, hot wallet,
  JWT secret, Sentry DSN, fee config, limits).
- GitHub Actions CI (lint → type → test → build).
- Create `PROGRESS.md` with the full task checklist copied from each spec.
- **Gate:** `docker compose config` valid; empty test suite passes; CI file lints.

### Phase 1 — Domain core (no framework, pure logic)
Spec: `02-BACKEND-SPEC.md` → Money, Ledger, Provably Fair, Game Math.
- `Money` value object (Decimal, currency, rounding policy) + property tests.
- Double‑entry **ledger** rules: transactions/entries, balance projection, invariant
  "entries sum to zero" enforced in the domain + property tests.
- Provably‑fair core: seed commitment, HMAC‑SHA256 outcome derivation, per‑game
  result mapping for **dice, coinflip, mines, plinko, roulette, slots, crash**, with
  known‑answer (test‑vector) tests and a `verify()` that matches the frontend.
- House‑edge / RTP applied per game; documented constants.
- **Gate** + ≥ 90% coverage on `domain/`.

### Phase 2 — App skeleton, config, auth, balances
Spec: `02` → Config, Auth (Telegram initData), Users, Balances API.
- Frozen settings via Pydantic `BaseSettings`; DI wiring; structlog; error mapping.
- SQLAlchemy models + first Alembic migration (users, accounts, ledger_*).
- Telegram `initData` HMAC validation use case → session JWT (+ refresh).
- `GET /api/me`, balances projected from the ledger; deposit a signup bonus via ledger.
- Integration tests on real PG/Redis (testcontainers).
- **Gate.**

### Phase 3 — Instant games (single‑player, request/response)
Spec: `02` → Games engine + `01` → game rules. Implement **dice, coinflip, mines,
plinko, roulette, slots**.
- One bet use case per game: lock funds via ledger, derive outcome (Phase 1), settle
  payout, increment nonce, persist round, all idempotent.
- Mines is stateful: `bet → reveal(tile)* → cashout`. Plinko/roulette/slots are
  single‑shot. Slots needs a configurable reel/paytable.
- REST endpoints + Pydantic schemas + per‑game integration tests incl. idempotency
  replay and insufficient‑funds paths.
- **Gate.**

### Phase 4 — Crash engine (realtime, multiplayer)
Spec: `02` → Crash engine + WebSocket.
- A single authoritative **crash worker**: round lifecycle (betting → running →
  crashed → settle), crash point from committed seed, tick multiplier, publish ticks
  to Redis pub/sub.
- WebSocket endpoint streams ticks; place‑bet and cash‑out over WS, validated against
  the authoritative round; auto‑cashout support.
- Deterministic engine tests (fake clock) + a load test target for tick fan‑out.
- **Gate.**

### Phase 5 — Web3 wallet (TON + USDT)
Spec: `02` → Wallet, Deposits, Withdrawals; `01` → money flows.
- TON adapter behind a `Protocol` with a **fake** for tests/local.
- Deposit watcher worker: poll hot wallet, match incoming USDT jetton transfers by
  comment/memo, create deposit, credit via ledger after N confirmations (idempotent,
  outbox).
- Withdrawal processor worker: validate balance & limits, reserve via ledger, sign &
  broadcast, track confirmations, finalize or refund on failure; manual‑review queue
  above threshold.
- TON Connect challenge/verify endpoint for wallet linking.
- Integration tests against the fake chain covering reorg/duplicate/under‑confirmed.
- **Gate.**

### Phase 6 — Telegram bot
Spec: `02` → Bot. aiogram 3 handlers: `/start` (with referral payload), menu,
Mini App launch button, balance, deposit/withdraw deep links, win/withdraw
notifications fed from the outbox. **Gate.**

### Phase 7 — Mini App UI (after design exists)
Spec: `03-WEBAPP-SPEC.md`. Implement the design from `04`'s output: shell + theming,
balance header, game lobby, each game screen, bet panel, deposit/withdraw sheets,
history, **provably‑fair verifier**, leaderboard, responsible‑gaming center.
Wire REST + the crash WebSocket; TON Connect for deposits.
- **Gate** (frontend gate too).

### Phase 8 — Compliance, social, hardening
Spec: `01` → Safety; `02` → Security. Responsible‑gaming limits & self‑exclusion,
reality‑check reminders, age gate, AML hooks; leaderboard & referrals; rate limiting,
idempotency middleware, structured audit log of all financial events; metrics
dashboards; admin endpoints. **Gate.**

### Phase 9 — E2E, docs, delivery
- End‑to‑end happy path test (auth → deposit → play each game → withdraw).
- Crash engine load test results recorded.
- `README.md`: one‑command local run, architecture diagram (mermaid), env setup, how
  to verify a game outcome by hand, test/coverage instructions, design decisions &
  trade‑offs (this section is what a reviewer reads first — make it excellent).
- Final full gate green. Tag `v1.0.0`.

## The autonomy loop (per phase)

```
read spec section → write tests + code → run gate → if red: fix → if green:
update PROGRESS.md, commit (Conventional Commit) → next phase
```

Stop only for a hard blocker (missing live secret or contradictory spec), and even
then keep building everything that isn't blocked. Record assumptions in `PROGRESS.md`
instead of asking. See `CLAUDE.md` §5.

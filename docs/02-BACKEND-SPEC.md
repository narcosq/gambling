# 02 — BACKEND SPEC

High‑quality async Python backend. Follow `CLAUDE.md` for stack and conventions. This
file is the implementation contract: data model, fairness math, money rules, API
surface, workers, security, and the phased task list.

---

## Architecture

Hexagonal layering, dependencies pointing inward:

```
presentation/   FastAPI routers, WebSocket handlers, aiogram handlers, schemas
   │  (depends on application)
application/    use cases, ports (typing.Protocol), unit-of-work, DTOs
   │  (depends on domain)
domain/         entities, value objects, money, ledger rules, game math — NO I/O
infrastructure/ sqlalchemy repos, redis, ton adapter, outbox relay, settings, logging
   (implements application ports; depends on domain)
```

Three runnable processes share `src/app`:
- **api** — FastAPI (REST + WebSocket).
- **bot** — aiogram long‑polling/webhook.
- **worker** — APScheduler/asyncio loops: deposit watcher, withdrawal processor, crash
  engine, outbox relay, reconciliation. (Can be one process with tasks, or split.)

## Money rules

- `domain/money.py`: a `Money` value object wrapping `Decimal` + `Currency`.
  - One rounding policy (`ROUND_HALF_EVEN`, configurable scale per currency).
  - Arithmetic only between same currency; mixing raises.
  - No construction from `float`; only from `str`/`int`/`Decimal`.
- Persisted as `NUMERIC(38, 18)`. Display scale (USDT = 6) applied only at the edge.
- Property tests (hypothesis): associativity within scale, no precision loss on
  round‑trips, ledger sums remain exact.

## Ledger (double‑entry) — the heart of the system

Tables:

```
accounts            id, owner_type(user|house|hot_wallet|fees|bonus|escrow),
                    owner_id (nullable for system), currency, created_at
ledger_transactions id, type(deposit|withdrawal|bet|payout|bonus|refund|adjustment|
                    fee), idempotency_key UNIQUE, reference, metadata JSONB,
                    created_at
ledger_entries      id, transaction_id FK, account_id FK, amount NUMERIC(38,18) signed,
                    currency, created_at        -- append-only, never updated/deleted
```

Rules (enforced in `domain/ledger.py`, asserted in tests):
- Every transaction's entries **sum to exactly zero** per currency.
- Entries are immutable. Corrections are new `adjustment`/`refund` transactions.
- A balance is `SUM(amount)` over an account's entries. Maintain a cached
  `account_balances` projection updated **inside the same DB transaction** (or a
  trigger) for O(1) reads; the cache must always equal the sum (reconciliation job
  verifies).
- Posting a transaction requires the idempotency key; re‑posting the same key returns
  the existing transaction (no new entries).

Example bet→settle as ledger transactions:
- `bet`: debit user, credit escrow (stake locked).
- `payout` (win): debit escrow → credit user the winnings, debit escrow/house the rest;
  `fee` entries move house edge to the `fees`/`house` account.
- `refund`: on canceled round, reverse the escrow.

A reviewer should be able to compute house GGR from `fees`+`house` accounts alone.

## Provably fair

`domain/fairness.py`:
- Each user holds a **server seed** (random 32 bytes, stored encrypted) with published
  `sha256(server_seed)` commitment, a user‑editable **client seed**, and a per‑(seed)
  **nonce** that increments each bet.
- Outcome bytes: `digest = HMAC_SHA256(key=server_seed, msg=f"{client_seed}:{nonce}")`.
  For games needing more entropy, chain with a cursor index (`:{nonce}:{cursor}`).
- Map digest → game result deterministically:
  - **Dice:** first 4 bytes → uint → `% 100000 / 1000.0` ⇒ 0.000–99.999.
  - **Coinflip:** first byte parity.
  - **Mines:** Fisher–Yates shuffle of tile indices seeded from the digest stream;
    first M are mines.
  - **Plinko:** per‑row left/right from successive bits → bucket index.
  - **Roulette:** uint % 37.
  - **Slots:** per‑reel index from digest stream against weighted reel strips.
  - **Crash:** per‑round seed → `h = HMAC...`; with house edge `e`, instant‑bust on a
    1/N draw, else `crash = floor((100*2**52 - h_mod) / (2**52 - h_mod)) / 100` style
    formula (document the exact constants and edge). Publish the seed chain so each past
    round verifies against the next hash.
- `verify(server_seed, client_seed, nonce, game, params) -> result` is **pure** and has
  known‑answer tests. The frontend ships the same algorithm; a shared test vector file
  guarantees parity.
- Seed rotation: user requests rotation → new seed + commitment issued, **old seed
  revealed**, nonce resets. Past rounds verify against the now‑revealed seed.

## Per‑game payout & edge

Define constants in `domain/games/<game>.py`; document each in `README`:
- Dice/Limbo‑style: `multiplier = (1 - edge) / win_probability`.
- Mines: product of `(tiles_left)/(safe_left)` per pick × `(1 - edge)`.
- Plinko/Slots/Roulette: paytables with target RTP = `1 - edge`.
Edges configurable via settings, defaulting to a realistic 1–4% band.

## Data model (beyond ledger)

```
users              id, telegram_id UNIQUE, username, status(active|self_excluded|banned),
                   created_at, referred_by FK, age_ack_at
sessions           jwt/refresh handled in Redis (no table) or sessions table if preferred
fairness_seeds     id, user_id, server_seed_enc, server_seed_hash, client_seed,
                   nonce, active bool, revealed_at
game_rounds        id, user_id, game, bet_amount, currency, seed_id FK, client_seed,
                   nonce, params JSONB, result JSONB, payout, multiplier,
                   status(open|settled|refunded), created_at, settled_at
crash_rounds       id, server_seed_enc, seed_hash, crash_point, status, prev_hash,
                   started_at, crashed_at
crash_bets         id, round_id FK, user_id, bet_amount, auto_cashout, cashed_out_at,
                   cashout_multiplier, payout, status
deposits           id, user_id, chain, jetton, memo UNIQUE, tx_hash, amount,
                   confirmations, status(detected|confirmed|credited|orphaned),
                   detected_at, credited_at, idempotency_key
withdrawals        id, user_id, chain, to_address, amount, fee, status(requested|
                   reserved|review|approved|broadcast|confirmed|failed|refunded),
                   tx_hash, idempotency_key, reviewed_by, created_at, finalized_at
outbox             id, event_type, payload JSONB, status(pending|sent|failed), attempts,
                   created_at, sent_at
rg_limits          user_id, deposit_daily, loss_daily, wager_daily, session_minutes,
                   self_excluded_until, updated_at
audit_log          id, actor, action, entity, entity_id, data JSONB, created_at
```

All money columns `NUMERIC(38,18)`. Every change has an Alembic migration with downgrade.

## API surface (FastAPI)

Auth & profile
- `POST /api/auth/telegram` — body `{ init_data }`; validates HMAC + `auth_date`
  freshness; returns short‑lived JWT + refresh.
- `POST /api/auth/refresh`
- `GET  /api/me` — profile, balances (from ledger), rg limits, active seed hash.

Games (instant)
- `POST /api/games/dice/bet` `{ amount, target, direction, idempotency_key }`
- `POST /api/games/coinflip/bet`
- `POST /api/games/plinko/bet` `{ amount, rows, risk }`
- `POST /api/games/roulette/bet` `{ bets: [...] }`
- `POST /api/games/slots/spin`
- `POST /api/games/mines/bet` `{ amount, mines }` → opens round
- `POST /api/games/mines/{round_id}/reveal` `{ tile }`
- `POST /api/games/mines/{round_id}/cashout`
All return `{ round_id, result, payout, balance, fairness: { seed_hash, nonce } }`.

Crash (WebSocket `WS /ws/crash`)
- Server → client: `round_state` (betting/running/crashed), `tick {multiplier}`,
  `bet_accepted`, `cashout {multiplier, payout}`, `round_result {crash_point, hash}`.
- Client → server: `place_bet {amount, auto_cashout}`, `cashout`.
- Outcomes are server‑authoritative; the client never reports its own result.

Wallet
- `GET  /api/wallet/deposit-info` — hot wallet address + user memo + min/confirmations.
- `POST /api/wallet/tonconnect/challenge` / `verify` — link wallet via TON Connect.
- `POST /api/wallet/withdraw` `{ to_address, amount, idempotency_key }`
- `GET  /api/wallet/transactions` — paginated deposits/withdrawals.

Fairness
- `GET  /api/fairness/seed` — active server‑seed hash + client seed + nonce.
- `POST /api/fairness/client-seed` `{ client_seed }`
- `POST /api/fairness/rotate` — rotate + reveal previous seed.
- `POST /api/fairness/verify` `{ server_seed, client_seed, nonce, game, params }`.

Social & RG
- `GET  /api/leaderboard?window=day|week|all&metric=profit|wager`
- `GET  /api/history?game=&cursor=`
- `POST /api/rg/limits`, `POST /api/rg/self-exclude`

Conventions: Pydantic v2 schemas, `Idempotency-Key` honored on all mutating routes,
typed error → RFC7807‑style JSON, request‑id correlation, OpenAPI auto‑docs.

## Workers

- **deposit_watcher** — polls TON for hot‑wallet jetton transfers; matches memo; upserts
  `deposits` (idempotent on tx_hash); on ≥ N confirmations posts a `deposit` ledger txn
  and enqueues a notification via outbox. Handles duplicates, orphans/reorgs, and
  under‑confirmed.
- **withdrawal_processor** — picks `approved` withdrawals; reserves via ledger; signs &
  broadcasts jetton transfer; polls confirmations; finalizes (`confirmed`) or refunds
  (`failed`). Respects per‑run rate limits and a daily on‑chain budget.
- **crash_engine** — single authoritative loop; computes crash point from the round
  seed; ticks multiplier on a fixed cadence; publishes to Redis pub/sub; settles all
  bets at crash/cashout; chains the next round's seed hash.
- **outbox_relay** — delivers domain events (bot notifications, metrics) with retries.
- **reconciliation** — verifies cached balances == ledger sums and (on testnet) hot
  wallet balance == Σ user balances + house; alerts on drift.

## Security

- **initData validation** per Telegram spec: build `data_check_string`, secret =
  `HMAC_SHA256("WebAppData", bot_token)`, compare `HMAC_SHA256(secret, data_check_string)`
  to `hash`; reject stale `auth_date`.
- JWT access (short TTL) + refresh; sessions revocable via Redis.
- **Idempotency middleware**: store first response per `(user, key)`; replay returns it.
- **Concurrency safety**: balance‑mutating use cases use `SELECT ... FOR UPDATE` on the
  account row (or a Redis lock) within the unit of work; combined with idempotency keys
  this prevents double‑spend and double‑cashout. Crash cashout is settled only by the
  engine, never the client.
- **Rate limiting**: Redis token bucket per user + per IP on auth/bet/withdraw.
- **Wallet key handling**: hot wallet mnemonic only from secret store; signing isolated
  behind the TON port; document a hot/cold split and withdrawal review threshold.
- **AML hooks**: withdrawal velocity checks, address risk flag stub, manual‑review queue.
- Input validation on every schema; no raw SQL with interpolation; output never leaks
  internals; full `audit_log` for financial events.

## Testing strategy

- **Unit / property** (`domain/`): money, ledger invariants, every game's outcome
  mapping, crash formula — with committed **test vectors** shared with the frontend.
- **Integration** (testcontainers PG + Redis): use cases, idempotency replay,
  insufficient funds, mines reveal/cashout races, deposit double‑confirm, withdrawal
  failure→refund.
- **Realtime**: crash engine with a fake clock; deterministic round outcomes; cashout
  race resolved server‑side.
- **E2E** (Phase 9): auth → deposit → play each game → withdraw, against the fake chain.
- Coverage ≥ 90% domain, ≥ 85% application; CI enforces.

## Task list (mirror into PROGRESS.md, tick as you go)

**P1 Domain**
- [ ] P1.1 `Money` value object + property tests
- [ ] P1.2 Ledger entities + zero‑sum invariant + balance projection + tests
- [ ] P1.3 Fairness core (HMAC, seed commitment, rotation) + known‑answer tests
- [ ] P1.4 Game math: dice, coinflip, mines, plinko, roulette, slots, crash + vectors

**P2 Skeleton/auth/balances**
- [ ] P2.1 Settings (frozen), DI, structlog, error mapping
- [ ] P2.2 SQLAlchemy models + Alembic migration (users, accounts, ledger_*, seeds)
- [ ] P2.3 initData auth → JWT + refresh
- [ ] P2.4 `GET /api/me` + ledger‑projected balances + signup bonus

**P3 Instant games**
- [ ] P3.1 Generic bet→settle use case (lock/settle/idempotent)
- [ ] P3.2 Dice, Coinflip, Roulette, Plinko, Slots endpoints + tests
- [ ] P3.3 Mines stateful round (bet/reveal/cashout) + race tests

**P4 Crash**
- [ ] P4.1 Crash engine loop + seed chain + settlement
- [ ] P4.2 WebSocket endpoint + Redis pub/sub fan‑out + auto‑cashout
- [ ] P4.3 Deterministic engine tests + load test

**P5 Wallet**
- [ ] P5.1 TON port + fake adapter + real adapter (testnet)
- [ ] P5.2 Deposit watcher (memo match, confirmations, idempotent credit)
- [ ] P5.3 Withdrawal processor (reserve/sign/broadcast/finalize/refund + review)
- [ ] P5.4 TON Connect link flow

**P6 Bot**
- [ ] P6.1 aiogram handlers: /start (+referral), menu, Mini App button, balance
- [ ] P6.2 Outbox‑driven notifications (wins, withdrawals, reality‑checks)

**P8 Hardening** (P7 is frontend)
- [ ] P8.1 RG limits + self‑exclusion enforcement across all bet/deposit paths
- [ ] P8.2 Rate limiting + idempotency middleware + audit log
- [ ] P8.3 Metrics + health/readiness + reconciliation job
- [ ] P8.4 Admin endpoints (review queue, toggles, P&L)

**P9 Delivery**
- [ ] P9.1 E2E test, load test results
- [ ] P9.2 README (run, verify fairness, trade‑offs) + mermaid architecture diagram

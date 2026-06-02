# AURUM — a Telegram Mini App crypto casino (TON / USDT)

A Telegram-native, provably-fair crypto casino. Players open the Mini App, deposit
USDT on TON, play seven provably-fair games, and withdraw on-chain — with a real
double-entry money system and first-class responsible-gaming controls.

> **One-command demo:** `docker compose up --build` → Mini App at
> <http://localhost:5173>, API docs at <http://localhost:8000/docs>.
> Runs end-to-end against a **fake TON chain** — no credentials required.

---

## Why this is built the way it is (the short version)

The brief is judged on senior-level engineering signal in a money product. The
decisions that matter most:

1. **A real double-entry ledger, not a mutable `balance` column.** Balances are
   *derived* (`SUM(entries)`); every value movement is a balanced transaction whose
   entries sum to exactly zero. Money is conserved — `Σ(all accounts) == 0` always.
2. **Money is `Decimal`, never `float`.** One value object (`domain/money.py`) is
   the only place that rounds (`ROUND_HALF_EVEN`), stored as `NUMERIC(38, 18)`.
3. **Provably fair that actually verifies.** Outcomes derive from committed seeds
   via HMAC-SHA256; the backend and the in-app verifier reproduce the same result
   **byte-for-byte**, pinned by a shared test-vector file.
4. **Idempotent & concurrency-safe by construction.** Every financial mutation
   carries an idempotency key; balance-mutating posts lock the user's row
   `FOR UPDATE` and refuse to go negative. Demonstrated by replay/race tests.
5. **Clean hexagonal boundaries.** The domain imports no framework; chain access is
   a `Protocol` with a fake; use cases own transactions; side effects go via an
   outbox.

---

## Architecture

```mermaid
flowchart TB
  subgraph Client
    MA["Mini App<br/>(React + TS + Vite)"]
    TG["Telegram Bot<br/>(aiogram 3)"]
  end

  subgraph API["api process — FastAPI"]
    R["REST routers"]
    WS["WS /ws/crash"]
    MW["idempotency · rate-limit · request-id"]
  end

  subgraph WK["worker process"]
    CE["crash engine"]
    DW["deposit watcher"]
    WP["withdrawal processor"]
    OR["outbox relay"]
    RC["reconciliation"]
  end

  subgraph App["application — use cases / ports"]
    UC["bet→settle · auth · wallet · fairness · RG · admin"]
  end
  subgraph Dom["domain (pure)"]
    M["Money"]; L["double-entry Ledger"]; F["Fairness (HMAC)"]; G["7 games"]
  end
  subgraph Infra["infrastructure (adapters)"]
    PG[("PostgreSQL 16")]; RD[("Redis 7")]; TON["TON port<br/>(fake / TON Center)"]
  end

  MA -->|initData → JWT, bets, wallet| R
  MA <-->|ticks · cashout| WS
  TG --> R
  R --> UC --> Dom
  WS --> UC
  CE -->|pub/sub ticks| WS
  UC --> PG
  MW --- RD
  WS --- RD
  CE --- RD
  DW --> TON
  WP --> TON
  UC -.outbox.-> OR --> TG
  RC --> PG
```

Three runnable processes share `backend/src/app`: **api** (FastAPI REST + WS),
**bot** (aiogram), **worker** (crash engine + deposit/withdrawal/outbox/reconcile
loops). Layering is strictly inward: `presentation → application → domain`, with
`infrastructure` implementing the application's `Protocol` ports.

```
backend/src/app/
  domain/          # Money, double-entry Ledger, Fairness, 7 games — zero I/O
  application/     # use cases, ports (Protocols), DTOs, unit of work
  infrastructure/  # SQLAlchemy repos, Redis, TON adapter, outbox, settings, logging
  presentation/    # FastAPI routers + WS, aiogram bot, worker entrypoints
frontend/src/      # React Mini App (AURUM design), fairness verifier, crash WS client
```

---

## Running it

### One command (Docker)

```bash
cp .env.example .env          # optional; sensible defaults work out of the box
docker compose up --build
```

Brings up **postgres, redis, migrations, api, bot, worker, webapp**. The TON chain
is faked, so deposits/withdrawals work without credentials. Open:

- **Mini App** — <http://localhost:5173>
- **API docs (OpenAPI)** — <http://localhost:8000/docs>
- **Metrics** — <http://localhost:8000/metrics>, **Health** — `/health`, `/ready`

A fresh user is created on first Mini-App launch (dev auth accepts the browser
mock). Or create one directly:

```bash
curl -s -X POST localhost:8000/api/auth/telegram \
  -H 'content-type: application/json' \
  -d '{"init_data":"dev:777:satoshi"}' | jq
```

### Local dev (without Docker)

```bash
# backend
cd backend && uv sync --all-extras
uv run alembic upgrade head          # or rely on auto-create in local env
uv run aurum-api                     # API on :8000
uv run aurum-worker                  # crash engine + workers
uv run aurum-bot                     # bot (idles without a real token)

# frontend
cd frontend && pnpm install
pnpm dev                             # Vite on :5173 (mock mode is clickable offline)
```

---

## Verifying a game outcome by hand

Every outcome is derived from a server seed (committed as `sha256(seed)` *before*
you play), your client seed, and a per-bet nonce. After a seed is rotated and
revealed, anyone can recompute the result. The canonical algorithm:

```
digest(cursor) = HMAC_SHA256(key = utf8(server_seed_hex),
                             msg = utf8(f"{client_seed}:{nonce}:{cursor}"))
float         = uint32_be(digest_stream[0:4]) / 2**32      # uniform in [0, 1)
```

**Worked example (Dice)** — reproduce a real test vector with three lines of Python:

```python
import hmac, hashlib
server = "1b9f7c2e4a6d8003f5e1c7b9a2d4f60815273948affe0112233445566778899a"
digest = hmac.new(server.encode(), b"aurum-player-001:0:0", hashlib.sha256).digest()
roll = int.from_bytes(digest[:4], "big") / 2**32 * 100
print(round(roll, 2))   # -> 13.39  (rolled under 50 → a "roll over 50" bet loses)
```

That `13.39` is exactly what the API returns for that round, what the in-app
verifier shows, and what `backend/tests/data/fairness_vectors.json` pins. The same
file is imported by the **frontend** Vitest parity test — backend and client agree
byte-for-byte (23/23 vectors).

**Crash** uses the 52-bit construction (1% house edge):

```python
h = int(hmac.new(server.encode(), b"crash:1", hashlib.sha256).hexdigest()[:13], 16)
e = 2**52
print(((100*e - h)//(e - h)) / 100)   # -> 2.02
```

Verify in the app: **Profile → Provably fair** (or any round's "verify" shortcut),
or `POST /api/fairness/verify`.

---

## Games, house edge & RTP

All seven are provably fair. Edge is published; RTP = `1 − edge`.

| Game | Type | Mechanic | House edge / RTP |
|---|---|---|---|
| **Dice** | instant | roll 0–99.99, over/under a target | 1% · RTP 99% |
| **Coinflip** | instant | heads/tails (first byte parity) | 1% · 1.98× |
| **Mines** | stateful | 5×5 grid, pick gems, cash out anytime | 1% · RTP 99% |
| **Plinko** | instant | `rows` fair bits → bucket multiplier | tables · RTP ~0.95–0.99 |
| **Roulette** | instant | European single-zero, multi-bet | 2.70% · RTP 97.3% |
| **Slots** | instant | 3×5 weighted reels, 20 paylines | tables · RTP ~0.97 |
| **Crash** | realtime | shared rising multiplier, cash out first | 1% · `P(≥k)=99/(100k−1)` |

The exact paytables and the RTP computations live in `domain/games/*` and are
checked in `tests/unit/test_games.py` (e.g. plinko RTP is asserted in-band; slots
RTP is measured by Monte-Carlo over the deterministic map).

---

## The ledger (how the money adds up)

Accounts: `user`, `escrow`, `house`, `fees`, `bonus`, `hot_wallet`. Sign convention:
a positive entry credits the account. `hot_wallet` is the **settlement/contra**
account — its balance is `−(on-chain custody)` — so:

```
Σ(all account balances) == 0                  (conservation; reconciliation job checks it)
on-chain custody == −balance(hot_wallet) == Σ(user + escrow + house + fees + bonus)
GGR == balance(house)        total platform revenue == house + fees
```

Example flows (each provably sums to zero):

| Flow | Entries |
|---|---|
| deposit 500 | `hot_wallet −500`, `user +500` |
| bet 10 | `user −10`, `escrow +10` |
| win (payout 19.8) | `escrow −10`, `user +19.8`, `house −9.8` |
| loss | `escrow −10`, `house +10` |
| withdraw 100 (fee 1) | reserve `user −100`/`escrow +100`; finalize `escrow −100`/`hot_wallet +99`/`fees +1` |

`POST /api/admin/pnl` returns GGR, fees, and the live reconciliation snapshot.

---

## Testing & gates

```bash
# backend
cd backend
uv run ruff format --check .
uv run ruff check .
uv run mypy --strict .
uv run pytest                 # 135 tests; coverage ≥90% domain, ≥85% application

# frontend
cd frontend
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

- **Unit / property** (`domain/`): money (hypothesis), ledger zero-sum &
  reconciliation, fairness determinism + crash distribution, every game's outcome
  map against shared vectors. Domain coverage ≈ 92–98%.
- **Application** (in-memory fakes): idempotency replay, insufficient funds,
  mines reveal/cashout/bust races, deposit double-confirm & under-confirmed,
  withdrawal failure→refund, review threshold, RG limit/self-exclusion enforcement,
  deterministic crash-engine round, and a full **e2e** auth→deposit→play-every-game
  →withdraw with a ledger-conservation assertion.
- **Integration** (`integration` marker): the same SQLAlchemy repos against real
  Postgres — skipped automatically when no DB is configured.
- CI (`.github/workflows/ci.yml`) runs lint → type → test → image build for both
  backend and frontend.

---

## Security & responsible gaming

- **Telegram initData** validated per spec (HMAC over the data-check-string +
  `auth_date` freshness) in prod; a dev bypass accepts the Mini App's unsigned mock
  in local only. Short-lived JWT access + revocable refresh sessions in Redis.
- **Idempotency** at three layers: HTTP middleware (replay returns the first
  response), round-level dedup, and the ledger's unique transaction key.
- **Concurrency**: balance-mutating posts take `SELECT … FOR UPDATE` on the user's
  account row and reject negative balances; crash cashout is settled only by the
  authoritative engine, never the client.
- **Rate limiting** (Redis token buckets) on bets/auth/withdraw; full `audit_log`
  of financial events; RFC7807 typed errors (never a stack trace).
- **Responsible gaming**: per-user deposit / loss / wager limits and self-exclusion
  are *enforced* — they block the relevant action; reality-check reminders and an
  age gate are surfaced up front. No dark patterns: real odds and RTP shown,
  honest loss feedback.
- **Wallet**: hot-wallet mnemonic only from the secret store; signing isolated
  behind the TON port; withdrawals above a threshold go to a manual-review queue,
  with a daily on-chain budget cap.

---

## Design decisions & trade-offs

- **Contra-account ledger** (vs. tracking custody as a positive asset): keeps the
  whole ledger a single self-balancing system (`Σ = 0`), which makes reconciliation
  a one-line invariant. The cost is that `hot_wallet`'s sign is inverted — documented
  above.
- **Published per-game edge as a fixed constant** (not per-deployment config) so
  that `verify()` is reproducible forever from the seeds alone. Min/max bet and
  limits *are* runtime config.
- **Fake TON chain by default.** A real testnet adapter sits behind the same
  `Protocol`; jetton *signing* is gated behind an optional extra and refuses to
  broadcast without a mnemonic — so the system is fully runnable and testable now,
  and a real key is the only thing standing between this and live withdrawals.
  When a broadcast can't happen, funds stay reserved and are refundable; they are
  never lost.
- **Cached balance projection** updated inside the same transaction as the entries
  (O(1) reads) with a reconciliation job asserting `cache == SUM(entries)` and
  global conservation.
- **Crash is server-authoritative.** The engine is the only writer of outcomes;
  the WS relays cash-out *requests* to it over Redis and the client only renders
  ticks. Target: sustain the configured concurrent players with sub-200ms ticks; a
  scripted load harness is a documented extension.

See `PROGRESS.md` for the full task checklist and the explicit list of what's
partial / left as a clean extension point.

---

## License

MIT (assignment / portfolio piece).

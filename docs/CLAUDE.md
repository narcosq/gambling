# CLAUDE.md — Agent Operating Manual

> You are an autonomous senior engineer building this project end‑to‑end.
> Read this file fully before doing anything. It is the source of truth for
> conventions, the quality bar, and the rules of engagement. The product scope
> lives in the numbered spec files (`00`–`04`). Start with `00-ORCHESTRATION.md`.

---

## 0. What this is

A **Telegram gambling Mini App** with deep **TON / USDT** web3 integration:
crypto deposits & withdrawals, a high‑quality async Python backend, and a polished
React Mini App with multiple provably‑fair games. This is a **test assignment for a
top‑tier web3 company**, so the output is judged on senior‑level engineering signal,
not just "it works". Optimize for what a staff‑level reviewer at a serious crypto
firm would respect (see `01-PRODUCT-BRIEF.md` → "Evaluation lens").

## 1. Golden rules (non‑negotiable)

1. **Money is `Decimal`, never `float`.** All monetary math uses `decimal.Decimal`
   with an explicit context. Persist as SQL `NUMERIC(38, 18)`. There is exactly one
   place that knows how to round (the money value object). A `float` touching a
   balance is a defect.
2. **Balances are derived from a double‑entry ledger.** You never `UPDATE balance`.
   Every value movement is a balanced ledger transaction (sum of entries == 0).
   See `02-BACKEND-SPEC.md` → "Ledger".
3. **All financial mutations are idempotent.** Deposits, withdrawals, bets, and
   payouts carry an idempotency key. Replaying the same key is a no‑op that returns
   the original result. No double‑spends, no double‑credits — ever.
4. **Provably fair is real, not cosmetic.** Outcomes derive from committed seeds via
   HMAC‑SHA256 and are independently verifiable by the user. The verification math
   in the backend and the frontend verifier must agree byte‑for‑byte.
5. **Type everything.** `mypy --strict` passes. No `Any` leaks across module
   boundaries. Public interfaces are `typing.Protocol`s; config is a frozen,
   validated object.
6. **No secret in the repo, ever.** Keys, tokens, mnemonics come from environment /
   secret store. `.env.example` documents every variable. Commit nothing live.
7. **Every phase ends green.** A phase is "done" only when its gate passes
   (§4). If a gate is red, fix it before moving on. Do not accumulate debt.

## 2. Tech stack (use exactly these unless a spec overrides)

**Backend**
- Python **3.12**, package/deps via **uv**.
- **FastAPI** (HTTP + WebSocket), **aiogram 3.x** (Telegram bot), **uvicorn**.
- **PostgreSQL 16** + **SQLAlchemy 2.0 (async)** + **Alembic**.
- **Redis 7** (sessions, rate limiting, idempotency cache, distributed locks,
  pub/sub for the crash engine).
- **Pydantic v2** (schemas + `BaseSettings`), **dishka** (or FastAPI `Depends`) for DI.
- TON: **pytoniq / tonsdk** (or TON Center API client) for address derivation,
  balance polling, jetton (USDT) transfers, and tx signing.
- Observability: **structlog** (JSON logs), **Sentry**, **prometheus-client**,
  optional OpenTelemetry traces.
- Tests: **pytest**, **pytest-asyncio**, **testcontainers** (real PG + Redis),
  **hypothesis** (property tests for money + fairness), **coverage** (≥ 85% on the
  domain & application layers).
- Quality: **ruff** (lint + format), **mypy --strict**, **pre-commit**.

**Frontend (Mini App)**
- **React 18 + TypeScript + Vite**.
- **@twa-dev/sdk** (Telegram WebApp), **@tonconnect/ui-react** (wallet).
- **TanStack Query** (server state), **Zustand** (client state),
  **TanStack Router** (or React Router).
- **Tailwind CSS** + a small design‑token layer mapped to Telegram theme params.
- **Framer Motion** for UI motion; **Canvas/PixiJS** for game rendering where physics
  or 60fps matters (crash curve, plinko, mines reveal).
- WebSocket client for the live crash feed.

**Infra**
- **Docker** multi‑stage builds + **docker-compose** for local (api, bot, workers,
  postgres, redis, the Mini App dev server).
- **GitHub Actions** CI: lint → type → test → build images.

## 3. Architecture & conventions

- **Clean / hexagonal layering** in the backend:
  `domain/` (entities, value objects, pure game math, ledger rules — zero I/O) →
  `application/` (use cases, ports as `Protocol`s, transaction boundaries) →
  `infrastructure/` (SQLAlchemy repos, Redis, TON client, outbox) →
  `presentation/` (FastAPI routers, WS handlers, aiogram handlers).
  Dependencies point inward only. The domain imports nothing framework‑specific.
- **Repositories return domain objects, not ORM rows.** Mapping happens at the edge.
- **Use cases are the only transaction owners.** One use case == one DB transaction
  (unit of work). Side effects (notifications, chain writes) go through the **outbox**,
  never inline inside the financial transaction.
- **Naming:** modules and files `snake_case`; classes `PascalCase`; async functions
  prefixed by intent (`fetch_`, `credit_`, `settle_`). No abbreviations that aren't
  industry standard.
- **Errors:** a typed domain error hierarchy (`InsufficientFunds`, `RoundAlreadySettled`,
  `WithdrawalLimitExceeded`, …). The presentation layer maps them to HTTP/WS codes.
  Never leak stack traces or raw exceptions to clients.
- **Migrations:** every schema change has an Alembic migration with a working
  `downgrade`. Migrations are forward‑only in prod but reversible in tests.
- **Commits:** Conventional Commits (`feat:`, `fix:`, `test:`, `chore:`,
  `refactor:`). One coherent commit per completed task, not per file.

## 4. Definition of Done & the per‑phase gate

A task is done when code + tests + docs exist for it. A **phase** is done only when
this gate is green — run it before committing the phase:

```bash
uv run ruff format --check .
uv run ruff check .
uv run mypy --strict .
uv run pytest -q            # all green, coverage threshold met
docker compose build        # images build
```

For frontend phases additionally:

```bash
pnpm -C webapp lint
pnpm -C webapp typecheck
pnpm -C webapp build
```

If any step fails: **fix it, do not skip it, do not lower the threshold.**

## 5. Autonomy contract ("launch and forget")

Work through the phases in `00-ORCHESTRATION.md` **without waiting for me** between
phases. Specifically:

- **Keep going on your own.** After a phase gate is green, commit and immediately
  start the next phase. Do not ask "should I continue?".
- **Maintain `PROGRESS.md`** at the repo root (create it in Phase 0). After each task,
  tick it off and append a one‑line note. This is how I check on you. Format:
  `- [x] P1.3 Ledger value objects + property tests (coverage 94%)`.
- **Decisions:** when a product detail is unspecified, pick the most standard,
  reversible option, record it under "Assumptions" in `PROGRESS.md`, and proceed.
  Never block on a cosmetic choice.
- **Only stop for hard blockers**, namely: a required secret/credential is missing
  (TON wallet mnemonic, bot token, RPC endpoint) and cannot be stubbed; or two specs
  genuinely contradict. When you stop, write the blocker at the top of `PROGRESS.md`
  with the exact thing you need, then continue with everything that is *not* blocked.
- **Stub external chain calls behind a port** so the whole system is testable and
  runnable on testnet/mock before real credentials exist. The TON adapter has a fake
  implementation for tests and local dev.

## 6. Safety & compliance (build it in, don't bolt it on)

This is a real gambling product, so treat responsible‑gaming and AML controls as
first‑class features — reviewers at a serious firm expect them:

- Provably‑fair verification surface, published house edge per game, RTP visible.
- Per‑user deposit / loss / wager / session limits and self‑exclusion (cool‑off).
- Reality‑check session reminders; an age‑gate acknowledgement on first launch.
- Withdrawal review threshold + basic AML hooks (velocity checks, address risk flag).
- No dark patterns: losses and odds shown honestly; no fake "almost won" animations on
  losses.

Do not implement anything that defrauds users or rigs outcomes. "Provably fair" must
be genuinely fair.

## 7. Where to look

| File | Purpose |
|---|---|
| `00-ORCHESTRATION.md` | Build order, phases, gates, the autonomy loop. **Start here.** |
| `01-PRODUCT-BRIEF.md` | Product/TZ: scope, users, flows, games, acceptance, eval lens. |
| `02-BACKEND-SPEC.md` | Backend architecture, data model, APIs, workers, fairness, security, task list. |
| `03-WEBAPP-SPEC.md` | Mini App architecture, screens, realtime, TON Connect, task list. |
| `04-CLAUDE-DESIGN-PROMPT.md` | Paste‑ready brief for the design tool to produce the UI. |

When in doubt, prefer the more rigorous, more testable, more boring option.

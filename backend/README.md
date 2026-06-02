# AURUM backend

Async Python backend for the AURUM Telegram Mini App crypto casino — hexagonal
architecture, a double-entry `Decimal` ledger, provably-fair game math, a realtime
crash engine, and TON/USDT money rails behind a port.

See the repository root [`README.md`](../README.md) for how to run everything,
verify a game outcome by hand, and the design trade-offs. Layout:

```
src/app/
  domain/         # entities, Money, ledger, fairness, game math — zero I/O
  application/    # use cases, ports (Protocols), unit of work, DTOs
  infrastructure/ # SQLAlchemy repos, Redis, TON adapter, outbox, settings, logging
  presentation/   # FastAPI (REST + WS), aiogram bot, worker entrypoints
```

Quick start (from this directory):

```bash
uv sync --all-extras
uv run ruff check .
uv run mypy --strict .
uv run pytest -q
```

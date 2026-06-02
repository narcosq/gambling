"""Prometheus business metrics — a single shared registry for API + worker.

These instruments live in one module so both the FastAPI process (game/wallet
routers) and the worker process (deposit/withdrawal loops, crash engine) write to
the *same* metric objects. They are registered against :data:`REGISTRY`, a private
:class:`CollectorRegistry`, which keeps them out of the global default registry and
makes the module safe to import repeatedly (e.g. across many ``create_app`` calls in
tests) without "Duplicated timeseries" errors.

Cardinality discipline: labels are bounded, low-arity dimensions only — game name,
withdrawal status — never raw user ids or URL paths. Money is observed as a
``float`` here **only** for the metric value (Prometheus samples are doubles); the
source of truth stays :class:`~app.domain.money.Money`/``Decimal``. A metric sample
is a lossy gauge, never a balance, so this does not violate the money-path rule.
"""

from __future__ import annotations

from decimal import Decimal

from prometheus_client import CollectorRegistry, Counter, Gauge, Histogram

from app.domain.money import Money

#: Shared registry for business metrics (separate from the per-app HTTP registry).
REGISTRY = CollectorRegistry()

bets_total = Counter(
    "aurum_bets_total",
    "Bets placed, by game.",
    ["game"],
    registry=REGISTRY,
)
payout_total = Counter(
    "aurum_payout_total",
    "Total amount paid out to players (USDT).",
    registry=REGISTRY,
)
ggr_gauge = Gauge(
    "aurum_ggr_usdt",
    "Gross gaming revenue — house P&L from the ledger (USDT).",
    registry=REGISTRY,
)
deposits_total = Counter(
    "aurum_deposits_total",
    "Deposits credited (count).",
    registry=REGISTRY,
)
deposits_amount_total = Counter(
    "aurum_deposits_amount_total",
    "Total amount credited via deposits (USDT).",
    registry=REGISTRY,
)
withdrawals_total = Counter(
    "aurum_withdrawals_total",
    "Withdrawals by terminal status.",
    ["status"],
    registry=REGISTRY,
)
crash_round_duration = Histogram(
    "aurum_crash_round_duration_seconds",
    "Wall-clock duration of a crash round's running phase.",
    registry=REGISTRY,
    buckets=(0.5, 1, 2, 5, 10, 20, 30, 60, 120),
)


def _as_float(value: Decimal) -> float:
    """Lossy ``Decimal``→``float`` for a metric sample only (never a balance)."""
    return float(value)


def observe_bet(game: str) -> None:
    bets_total.labels(game=game).inc()


def observe_payout(amount: Money) -> None:
    """Record a player payout amount (no-op for non-positive amounts)."""
    if amount.is_positive:
        payout_total.inc(_as_float(amount.amount))


def set_ggr(amount: Money) -> None:
    ggr_gauge.set(_as_float(amount.amount))


def observe_deposit(amount: Money) -> None:
    deposits_total.inc()
    if amount.is_positive:
        deposits_amount_total.inc(_as_float(amount.amount))


def observe_withdrawal(status: str) -> None:
    withdrawals_total.labels(status=status).inc()


def observe_crash_round(duration_seconds: float) -> None:
    crash_round_duration.observe(max(duration_seconds, 0.0))

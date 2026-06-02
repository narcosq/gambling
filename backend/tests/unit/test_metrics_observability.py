"""Business metrics helpers + optional-Sentry no-op observability init."""

from __future__ import annotations

from typing import Any

from app.domain.money import Currency, Money
from app.infrastructure import metrics
from app.infrastructure.config import Settings
from app.infrastructure.observability import init_sentry

USDT = Currency.USDT


def _value(counter: Any, **labels: str) -> float:
    # prometheus_client stores the current value on the (possibly labelled) child.
    child = counter.labels(**labels) if labels else counter
    return float(child._value.get())


def test_observe_bet_increments_by_game() -> None:
    before = _value(metrics.bets_total, game="dice")
    metrics.observe_bet("dice")
    assert _value(metrics.bets_total, game="dice") == before + 1


def test_observe_payout_ignores_zero() -> None:
    before = _value(metrics.payout_total)
    metrics.observe_payout(Money.zero(USDT))
    assert _value(metrics.payout_total) == before
    metrics.observe_payout(Money.of("12.5", USDT))
    assert _value(metrics.payout_total) == before + 12.5


def test_observe_deposit_counts_and_sums() -> None:
    cbefore = _value(metrics.deposits_total)
    abefore = _value(metrics.deposits_amount_total)
    metrics.observe_deposit(Money.of("100", USDT))
    assert _value(metrics.deposits_total) == cbefore + 1
    assert _value(metrics.deposits_amount_total) == abefore + 100


def test_observe_withdrawal_labels_by_status() -> None:
    before = _value(metrics.withdrawals_total, status="confirmed")
    metrics.observe_withdrawal("confirmed")
    assert _value(metrics.withdrawals_total, status="confirmed") == before + 1


def test_set_ggr_gauge() -> None:
    metrics.set_ggr(Money.of("777", USDT))
    assert _value(metrics.ggr_gauge) == 777.0


def test_observe_crash_round_clamps_negative() -> None:
    # Should not raise on a negative duration (clamped to 0).
    metrics.observe_crash_round(-5.0)
    metrics.observe_crash_round(3.0)


def test_init_sentry_no_dsn_is_noop() -> None:
    settings = Settings(env="test", sentry_dsn="")
    assert init_sentry(settings) is False


def test_init_sentry_with_dsn_but_sdk_absent() -> None:
    # sentry_sdk is an optional extra; absent in this env -> init returns False, never raises.
    settings = Settings(env="test", sentry_dsn="https://example@sentry.invalid/1")
    assert init_sentry(settings) is False

"""Tests for responsible-gaming rule enforcement."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from app.domain.errors import LimitReached, SelfExcluded
from app.domain.money import Currency, Money
from app.domain.responsible_gaming import (
    DailyTotals,
    RGLimits,
    check_bet,
    check_deposit,
    check_session_minutes,
)

USDT = Currency.USDT
NOW = datetime(2026, 5, 31, tzinfo=UTC)


def usd(x: str) -> Money:
    return Money.of(x, USDT)


def totals(dep: str = "0", wag: str = "0", loss: str = "0") -> DailyTotals:
    return DailyTotals(deposited=usd(dep), wagered=usd(wag), net_loss=usd(loss))


def test_self_exclusion_blocks_everything() -> None:
    limits = RGLimits(self_excluded_until=NOW + timedelta(days=30))
    with pytest.raises(SelfExcluded):
        check_deposit(limits, totals(), usd("10"), NOW)
    with pytest.raises(SelfExcluded):
        check_bet(limits, totals(), usd("10"), NOW)


def test_self_exclusion_expires() -> None:
    limits = RGLimits(self_excluded_until=NOW - timedelta(days=1))
    check_deposit(limits, totals(), usd("10"), NOW)  # no raise


def test_deposit_limit() -> None:
    limits = RGLimits(deposit_daily=usd("500"))
    check_deposit(limits, totals(dep="400"), usd("100"), NOW)  # exactly at limit ok
    with pytest.raises(LimitReached):
        check_deposit(limits, totals(dep="450"), usd("100"), NOW)


def test_wager_limit() -> None:
    limits = RGLimits(wager_daily=usd("1000"))
    with pytest.raises(LimitReached):
        check_bet(limits, totals(wag="950"), usd("100"), NOW)


def test_loss_limit() -> None:
    limits = RGLimits(loss_daily=usd("200"))
    with pytest.raises(LimitReached):
        check_bet(limits, totals(loss="150"), usd("100"), NOW)


def test_no_limits_allows() -> None:
    check_bet(RGLimits(), totals(wag="999999"), usd("100"), NOW)
    check_deposit(RGLimits(), totals(dep="999999"), usd("100"), NOW)


def test_session_minutes_limit() -> None:
    limits = RGLimits(session_minutes=60)
    check_session_minutes(limits, 59)  # under the cap is fine
    with pytest.raises(LimitReached):
        check_session_minutes(limits, 60)  # at the cap blocks
    with pytest.raises(LimitReached):
        check_session_minutes(limits, 120)


def test_session_minutes_no_limit_allows() -> None:
    check_session_minutes(RGLimits(), 9999)  # no cap set
    check_session_minutes(RGLimits(session_minutes=0), 9999)  # cap 0 == disabled

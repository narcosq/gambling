"""Tests for the AML domain controls: velocity + address-risk decisions."""

from __future__ import annotations

from app.domain.aml import (
    AddressRisk,
    AmlDecision,
    WithdrawalVelocity,
    assess_address_risk,
    assess_velocity,
    combine,
    risk_to_decision,
)
from app.domain.money import Currency, Money

USDT = Currency.USDT


def usd(x: str) -> Money:
    return Money.of(x, USDT)


def vel(count: int, total: str) -> WithdrawalVelocity:
    return WithdrawalVelocity(count=count, total=usd(total))


def test_velocity_under_limits_allows() -> None:
    decision = assess_velocity(vel(2, "100"), usd("50"), max_count=5, max_total=usd("20000"))
    assert decision is AmlDecision.ALLOW


def test_velocity_count_includes_pending_request() -> None:
    # already 4 in window; this 5th is allowed (== max_count), a 6th would review
    assert (
        assess_velocity(vel(4, "100"), usd("50"), max_count=5, max_total=None) is AmlDecision.ALLOW
    )
    assert (
        assess_velocity(vel(5, "100"), usd("50"), max_count=5, max_total=None) is AmlDecision.REVIEW
    )


def test_velocity_total_includes_pending_request() -> None:
    assert (
        assess_velocity(vel(1, "19950"), usd("60"), max_count=0, max_total=usd("20000"))
        is AmlDecision.REVIEW
    )
    assert (
        assess_velocity(vel(1, "19950"), usd("40"), max_count=0, max_total=usd("20000"))
        is AmlDecision.ALLOW
    )


def test_velocity_disabled_rules() -> None:
    # max_count <= 0 disables count; max_total None disables value
    assert (
        assess_velocity(vel(999, "999999"), usd("1"), max_count=0, max_total=None)
        is AmlDecision.ALLOW
    )


def test_address_risk_stub_unknown_is_low() -> None:
    risk = assess_address_risk("EQ" + "A" * 46)
    assert risk.flagged is False
    assert risk.score == 0
    assert risk_to_decision(risk) is AmlDecision.ALLOW


def test_address_risk_empty_is_flagged() -> None:
    risk = assess_address_risk("   ")
    assert risk.flagged is True
    assert risk_to_decision(risk) is AmlDecision.REVIEW


def test_risk_to_decision_uses_high_cutoff() -> None:
    assert risk_to_decision(AddressRisk(score=69, flagged=False)) is AmlDecision.ALLOW
    assert risk_to_decision(AddressRisk(score=70, flagged=False)) is AmlDecision.REVIEW


def test_combine_review_wins() -> None:
    assert combine(AmlDecision.ALLOW, AmlDecision.ALLOW) is AmlDecision.ALLOW
    assert combine(AmlDecision.ALLOW, AmlDecision.REVIEW) is AmlDecision.REVIEW

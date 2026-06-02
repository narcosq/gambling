"""Responsible-gaming rules — pure checks the use cases enforce before money moves.

These are real controls, not decoration: when a limit would be breached, the
relevant action is *blocked* (a typed :class:`LimitReached` / :class:`SelfExcluded`
is raised), exactly as a serious operator requires.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from app.domain.errors import LimitReached, SelfExcluded
from app.domain.money import Money


@dataclass(frozen=True, slots=True)
class RGLimits:
    """Per-user limits. ``None`` means "no limit set"."""

    deposit_daily: Money | None = None
    loss_daily: Money | None = None
    wager_daily: Money | None = None
    session_minutes: int | None = None
    self_excluded_until: datetime | None = None


@dataclass(frozen=True, slots=True)
class DailyTotals:
    """Rolling 24h aggregates, projected from the ledger / rounds."""

    deposited: Money
    wagered: Money
    net_loss: Money  # max(0, wagered - won)


def assert_not_self_excluded(limits: RGLimits, now: datetime) -> None:
    until = limits.self_excluded_until
    if until is not None and now < until:
        raise SelfExcluded(
            f"Self-excluded until {until.isoformat()}; betting and deposits are disabled"
        )


def check_deposit(limits: RGLimits, totals: DailyTotals, amount: Money, now: datetime) -> None:
    assert_not_self_excluded(limits, now)
    if limits.deposit_daily is not None and (totals.deposited + amount) > limits.deposit_daily:
        raise LimitReached(f"Daily deposit limit {limits.deposit_daily} would be exceeded")


def check_bet(limits: RGLimits, totals: DailyTotals, stake: Money, now: datetime) -> None:
    assert_not_self_excluded(limits, now)
    if limits.wager_daily is not None and (totals.wagered + stake) > limits.wager_daily:
        raise LimitReached(f"Daily wager limit {limits.wager_daily} would be exceeded")
    if limits.loss_daily is not None and (totals.net_loss + stake) > limits.loss_daily:
        # conservative: a bet could realise up to ``stake`` of additional loss
        raise LimitReached(f"Daily loss limit {limits.loss_daily} would be exceeded")


def check_session_minutes(limits: RGLimits, session_minutes: int) -> None:
    """Block betting once a user's continuous session exceeds their own limit.

    ``session_minutes`` is the length (in whole minutes) of the user's current
    continuous play session, projected from the session-activity store. When the
    user has set a ``session_minutes`` limit and has reached or passed it, further
    bets are refused with a typed :class:`LimitReached` until the session resets.
    """
    cap = limits.session_minutes
    if cap is not None and cap > 0 and session_minutes >= cap:
        raise LimitReached(
            f"Session time limit of {cap} minutes reached; take a break before betting again"
        )

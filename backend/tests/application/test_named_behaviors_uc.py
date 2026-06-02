"""Focused application-level tests for the Step-7 named behaviors.

Complements the existing suites with distinct assertion angles (no overlap with
their cases):

* AML velocity routing — assert the routed withdrawal lands in REVIEW state and is
  therefore *not* picked up by the auto-pay processor (``approved()`` skips it).
* Withdrawal address allow-list — once a list exists, an unsaved address is rejected
  *before* any funds move (balance untouched).
* Admin game-toggle — a re-enabled game accepts bets again after a block.
* Circuit-breaker — a tripped withdrawals breaker pauses the processor helper.
* Session-minutes — the boundary minute (== cap) is the first to block.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from types import SimpleNamespace
from typing import cast

import pytest

from app.application.use_cases.wallet import WalletService
from app.domain.entities import WithdrawalStatus
from app.domain.errors import AddressNotAllowed, GameDisabled, LimitReached
from app.domain.money import Currency, Money
from app.infrastructure.config import Settings
from app.infrastructure.container import Container
from app.presentation.worker.workers import _withdrawals_halted

pytestmark = pytest.mark.asyncio
USDT = Currency.USDT
VALID_ADDR = "EQ" + "A" * 46
OTHER_ADDR = "EQ" + "C" * 46


def usd(x: str) -> Money:
    return Money.of(x, USDT)


# --- AML velocity -> REVIEW state, not auto-paid ------------------------------
async def test_velocity_review_lands_in_review_and_skips_processor(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    # value-velocity cap trips on the second large withdrawal -> REVIEW
    settings: Settings = wiring.settings.model_copy(
        update={
            "withdrawal_velocity_max_count": 0,
            "withdrawal_velocity_max_total": usd("500").amount,
        }
    )
    wallet = WalletService(wiring.uowf, settings, wiring.clock, wiring.ton, wiring.sessions)
    uid = await make_user()
    await fund(uid, "5000")

    await wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=usd("300"), idempotency_key="a0"
    )
    flagged = await wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=usd("300"), idempotency_key="a1"
    )
    assert flagged.review is True

    async with wiring.uowf() as uow:
        row = await uow.withdrawals.get(flagged.id)
        assert row is not None and row.status is WithdrawalStatus.REVIEW
        approved_ids = {w.id for w in await uow.withdrawals.approved()}
        review_ids = {w.id for w in await uow.withdrawals.in_review()}
    # the auto-pay processor only picks approved/reserved; a REVIEW row is held back
    assert flagged.id not in approved_ids
    assert flagged.id in review_ids


# --- address allow-list rejects before any money moves -----------------------
async def test_allowlist_rejects_unsaved_without_moving_funds(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")
    # save exactly one address -> the allow-list is now enforced
    await wiring.wallet.add_address(uid, VALID_ADDR, "home")

    before = (await wiring.account.get_me(uid)).balances[0].amount
    with pytest.raises(AddressNotAllowed):
        await wiring.wallet.request_withdrawal(
            user_id=uid, to_address=OTHER_ADDR, amount=usd("100"), idempotency_key="nope"
        )
    after = (await wiring.account.get_me(uid)).balances[0].amount
    assert after == before  # no reservation, no debit

    # the saved address still works
    ok = await wiring.wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=usd("100"), idempotency_key="ok"
    )
    assert ok.id > 0


# --- admin game-toggle: disable blocks, re-enable restores -------------------
async def test_game_reenabled_accepts_bets_again(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "100")
    await wiring.admin.toggle_game(admin="op", game="coinflip", enabled=False)
    with pytest.raises(GameDisabled):
        await wiring.games.play(
            user_id=uid,
            game="coinflip",
            amount=usd("10"),
            params={"side": "heads"},
            idempotency_key="cf-off",
        )
    await wiring.admin.toggle_game(admin="op", game="coinflip", enabled=True)
    res = await wiring.games.play(
        user_id=uid,
        game="coinflip",
        amount=usd("10"),
        params={"side": "heads"},
        idempotency_key="cf-on",
    )
    assert res.round_id > 0


# --- circuit-breaker pauses the withdrawal processor -------------------------
async def test_tripped_breaker_pauses_processor(wiring: SimpleNamespace) -> None:
    container = cast("Container", SimpleNamespace(operator_config=wiring.operator_config))
    assert await _withdrawals_halted(container) is False
    await wiring.operator_config.halt_withdrawals("custody_mismatch")
    assert await _withdrawals_halted(container) is True
    # operator resume clears it
    await wiring.operator_config.clear_withdrawals_halt()
    assert await _withdrawals_halted(container) is False


# --- session-minutes boundary: the cap minute is the first to block ----------
async def test_session_minutes_boundary_blocks_at_cap(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")
    await wiring.rg.set_limits(
        user_id=uid, deposit_daily=None, loss_daily=None, wager_daily=None, session_minutes=10
    )
    # first bet starts the session at minute 0 -> allowed
    await wiring.games.play(
        user_id=uid,
        game="dice",
        amount=usd("10"),
        params={"target": 50, "direction": "over"},
        idempotency_key="b0",
    )
    # advance to exactly the cap (10 min) -> blocked
    wiring.clock.advance(minutes=10)
    with pytest.raises(LimitReached):
        await wiring.games.play(
            user_id=uid,
            game="dice",
            amount=usd("10"),
            params={"target": 50, "direction": "over"},
            idempotency_key="b1",
        )

"""Use-case tests: session-time RG enforcement + AML withdrawal routing."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from types import SimpleNamespace

import pytest

from app.application.use_cases.wallet import WalletService
from app.domain.errors import LimitReached
from app.domain.money import Currency, Money
from app.infrastructure.config import Settings

pytestmark = pytest.mark.asyncio
USDT = Currency.USDT
VALID_ADDR = "EQ" + "A" * 46


def usd(x: str) -> Money:
    return Money.of(x, USDT)


def _wallet_with(wiring: SimpleNamespace, **overrides: object) -> WalletService:
    settings: Settings = wiring.settings.model_copy(update=overrides)
    return WalletService(wiring.uowf, settings, wiring.clock, wiring.ton, wiring.sessions)


# --- session-time tracking + enforcement -------------------------------------
async def test_login_starts_session_and_get_me_reports_minutes(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()  # authenticate_telegram touches the activity store
    assert (await wiring.account.get_me(uid)).session_minutes_today == 0
    wiring.clock.advance(minutes=25)
    me = await wiring.account.get_me(uid)
    assert me.session_minutes_today == 25


async def test_session_limit_blocks_betting(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")
    await wiring.rg.set_limits(
        user_id=uid,
        deposit_daily=None,
        loss_daily=None,
        wager_daily=None,
        session_minutes=30,
    )
    # bet at t0 starts the session; bet at t+20 keeps it alive (within idle window)
    await wiring.games.play(
        user_id=uid,
        game="dice",
        amount=usd("10"),
        params={"target": 50, "direction": "over"},
        idempotency_key="s0",
    )
    wiring.clock.advance(minutes=20)
    await wiring.games.play(
        user_id=uid,
        game="dice",
        amount=usd("10"),
        params={"target": 50, "direction": "over"},
        idempotency_key="s1",
    )
    # t+35 (15-min gap keeps the session continuous): now past the 30-min cap
    wiring.clock.advance(minutes=15)
    with pytest.raises(LimitReached):
        await wiring.games.play(
            user_id=uid,
            game="dice",
            amount=usd("10"),
            params={"target": 50, "direction": "over"},
            idempotency_key="s2",
        )


async def test_session_idle_reset_allows_betting_again(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")
    await wiring.rg.set_limits(
        user_id=uid,
        deposit_daily=None,
        loss_daily=None,
        wager_daily=None,
        session_minutes=30,
    )
    await wiring.games.play(
        user_id=uid,
        game="dice",
        amount=usd("10"),
        params={"target": 50, "direction": "over"},
        idempotency_key="i0",
    )
    # idle long past the idle-timeout: a fresh session starts, so betting resumes
    wiring.clock.advance(minutes=60)
    await wiring.games.play(
        user_id=uid,
        game="dice",
        amount=usd("10"),
        params={"target": 50, "direction": "over"},
        idempotency_key="i1",
    )
    assert (await wiring.account.get_me(uid)).session_minutes_today == 0


# --- AML withdrawal routing --------------------------------------------------
async def test_withdraw_velocity_routes_to_review(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "5000")
    # default max_count is 5; the 6th in-window withdrawal must go to REVIEW
    for i in range(5):
        res = await wiring.wallet.request_withdrawal(
            user_id=uid, to_address=VALID_ADDR, amount=usd("50"), idempotency_key=f"v{i}"
        )
        assert res.review is False
    sixth = await wiring.wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=usd("50"), idempotency_key="v5"
    )
    assert sixth.review is True


async def test_withdraw_value_velocity_routes_to_review(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    # raise count cap out of the way; trip the value cap instead
    wallet = _wallet_with(
        wiring,
        withdrawal_velocity_max_count=0,
        withdrawal_velocity_max_total=usd("500").amount,
    )
    uid = await make_user()
    await fund(uid, "5000")
    await wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=usd("300"), idempotency_key="vv0"
    )
    # 300 + 300 = 600 > 500 cap -> REVIEW
    second = await wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=usd("300"), idempotency_key="vv1"
    )
    assert second.review is True


async def test_aml_disabled_skips_velocity(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    wallet = _wallet_with(wiring, aml_enabled=False)
    uid = await make_user()
    await fund(uid, "5000")
    for i in range(8):  # well past the count cap, but AML is off
        res = await wallet.request_withdrawal(
            user_id=uid, to_address=VALID_ADDR, amount=usd("50"), idempotency_key=f"d{i}"
        )
        assert res.review is False

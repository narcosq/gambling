"""Use-case tests for instant games: idempotency, insufficient funds, RG, nonce."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from types import SimpleNamespace

import pytest

from app.domain.errors import InsufficientFunds, InvalidBet, LimitReached
from app.domain.money import Currency, Money

pytestmark = pytest.mark.asyncio
USDT = Currency.USDT


async def _play(wiring: SimpleNamespace, uid: int, key: str, amount: str = "10"):
    return await wiring.games.play(
        user_id=uid,
        game="dice",
        amount=Money.of(amount, USDT),
        params={"target": 50, "direction": "over"},
        idempotency_key=key,
    )


async def test_signup_bonus_credited(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    me = await wiring.account.get_me(uid)
    assert me.balances[0].amount == Money.of("100", USDT)  # signup bonus


async def test_idempotent_bet_replays(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    first = await _play(wiring, uid, "key-1")
    again = await _play(wiring, uid, "key-1")
    assert first.round_id == again.round_id
    assert first.balance == again.balance
    # only one round exists
    assert len(wiring.db.rounds) == 1


async def test_insufficient_funds(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    with pytest.raises(InsufficientFunds):
        await _play(wiring, uid, "big", amount="500")


async def test_nonce_increments_per_bet(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    r1 = await _play(wiring, uid, "n1")
    r2 = await _play(wiring, uid, "n2")
    assert r1.fairness.nonce == 0
    assert r2.fairness.nonce == 1


async def test_balance_moves_consistently(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    before = (await wiring.account.get_me(uid)).balances[0].amount
    result = await _play(wiring, uid, "bm1", amount="10")
    after = result.balance
    # net change == payout - stake
    assert after == before - Money.of("10", USDT) + result.payout


async def test_wager_limit_blocks(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    await wiring.rg.set_limits(
        user_id=uid, deposit_daily=None, loss_daily=None, wager_daily="15", session_minutes=None
    )
    await _play(wiring, uid, "w1", amount="10")  # ok (10 <= 15)
    with pytest.raises(LimitReached):
        await _play(wiring, uid, "w2", amount="10")  # 20 > 15


async def test_self_exclusion_blocks_bet(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    await wiring.rg.self_exclude(user_id=uid, days=30)
    from app.domain.errors import SelfExcluded

    with pytest.raises(SelfExcluded):
        await _play(wiring, uid, "se1")


async def test_mines_via_play_rejected(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    with pytest.raises(InvalidBet):
        await wiring.games.play(
            user_id=uid,
            game="mines",
            amount=Money.of("10", USDT),
            params={"mines": 3},
            idempotency_key="m1",
        )


async def test_ledger_conserved_after_bets(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    for i in range(20):
        await _play(wiring, uid, f"c{i}")
    recon = await wiring.uowf().ledger.reconcile(USDT)
    assert recon["total"].to_ledger().is_zero

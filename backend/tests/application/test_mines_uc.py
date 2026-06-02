"""Use-case tests for the stateful mines round."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from types import SimpleNamespace

import pytest

from app.domain.entities import RoundStatus
from app.domain.errors import InvalidBet, RoundAlreadySettled
from app.domain.money import Currency, Money

pytestmark = pytest.mark.asyncio
USDT = Currency.USDT


async def _start(wiring: SimpleNamespace, uid: int, mines: int = 3, key: str = "mk"):
    return await wiring.games.mines_start(
        user_id=uid, amount=Money.of("10", USDT), mines=mines, idempotency_key=key
    )


async def test_mines_full_win_cycle(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    state = await _start(wiring, uid)
    mines = set(wiring.db.rounds[state.round_id]["result"]["mine_positions"])
    safe = next(i for i in range(25) if i not in mines)
    revealed = await wiring.games.mines_reveal(user_id=uid, round_id=state.round_id, tile=safe)
    assert revealed.picks == 1
    assert revealed.current_multiplier > 1
    cashed = await wiring.games.mines_cashout(user_id=uid, round_id=state.round_id)
    assert cashed.status == RoundStatus.SETTLED.value
    assert cashed.payout is not None and cashed.payout > Money.of("10", USDT)


async def test_mines_bust(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    state = await _start(wiring, uid)
    mine = sorted(wiring.db.rounds[state.round_id]["result"]["mine_positions"])[0]
    busted = await wiring.games.mines_reveal(user_id=uid, round_id=state.round_id, tile=mine)
    assert busted.status == RoundStatus.SETTLED.value
    assert busted.payout == Money.zero(USDT)
    assert busted.mine_positions is not None  # board revealed on bust


async def test_reveal_after_settle_raises(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    state = await _start(wiring, uid)
    mine = sorted(wiring.db.rounds[state.round_id]["result"]["mine_positions"])[0]
    await wiring.games.mines_reveal(user_id=uid, round_id=state.round_id, tile=mine)
    # round is settled; a second reveal must be rejected (no double-spend)
    with pytest.raises(RoundAlreadySettled):
        await wiring.games.mines_reveal(user_id=uid, round_id=state.round_id, tile=mine + 1)


async def test_cashout_without_pick_rejected(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    state = await _start(wiring, uid)
    with pytest.raises(InvalidBet):
        await wiring.games.mines_cashout(user_id=uid, round_id=state.round_id)


async def test_mines_start_idempotent(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    a = await _start(wiring, uid, key="same")
    b = await _start(wiring, uid, key="same")
    assert a.round_id == b.round_id
    assert len(wiring.db.rounds) == 1


async def test_mines_double_reveal_same_tile(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    state = await _start(wiring, uid)
    mines = set(wiring.db.rounds[state.round_id]["result"]["mine_positions"])
    safe = next(i for i in range(25) if i not in mines)
    await wiring.games.mines_reveal(user_id=uid, round_id=state.round_id, tile=safe)
    with pytest.raises(InvalidBet):
        await wiring.games.mines_reveal(user_id=uid, round_id=state.round_id, tile=safe)

"""Operator controls: game kill switches, limit overrides, withdrawals breaker."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from types import SimpleNamespace

import pytest

from app.domain.errors import GameDisabled, GameRoundError
from app.domain.money import Currency, Money

pytestmark = pytest.mark.asyncio
USDT = Currency.USDT


async def test_get_config_lists_all_games_enabled_by_default(wiring: SimpleNamespace) -> None:
    cfg = await wiring.admin.get_config()
    assert cfg["withdrawals_halted"] is False
    assert cfg["disabled_games"] == []
    # Every known game (incl. crash) appears, enabled.
    assert cfg["games"]["dice"] is True
    assert cfg["games"]["crash"] is True


async def test_toggle_game_disables_then_enables(wiring: SimpleNamespace) -> None:
    res = await wiring.admin.toggle_game(admin="op", game="dice", enabled=False)
    assert res is False
    cfg = await wiring.admin.get_config()
    assert "dice" in cfg["disabled_games"]
    assert cfg["games"]["dice"] is False

    await wiring.admin.toggle_game(admin="op", game="dice", enabled=True)
    cfg2 = await wiring.admin.get_config()
    assert "dice" not in cfg2["disabled_games"]


async def test_toggle_unknown_game_raises(wiring: SimpleNamespace) -> None:
    with pytest.raises(GameRoundError):
        await wiring.admin.toggle_game(admin="op", game="bogus", enabled=False)


async def test_disabled_game_blocks_new_bet(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "100")
    await wiring.admin.toggle_game(admin="op", game="dice", enabled=False)
    with pytest.raises(GameDisabled):
        await wiring.games.play(
            user_id=uid,
            game="dice",
            amount=Money.of("10", USDT),
            params={"target": 50, "direction": "over"},
            idempotency_key="blocked-1",
        )


async def test_disabled_game_still_replays_existing_round(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    """Idempotent replay must NOT be refused once the round already exists."""
    uid = await make_user()
    await fund(uid, "100")
    first = await wiring.games.play(
        user_id=uid,
        game="dice",
        amount=Money.of("10", USDT),
        params={"target": 50, "direction": "over"},
        idempotency_key="replay-1",
    )
    await wiring.admin.toggle_game(admin="op", game="dice", enabled=False)
    # Same idempotency key: returns the existing result rather than raising.
    replay = await wiring.games.play(
        user_id=uid,
        game="dice",
        amount=Money.of("10", USDT),
        params={"target": 50, "direction": "over"},
        idempotency_key="replay-1",
    )
    assert replay.round_id == first.round_id


async def test_mines_disabled_blocks_start(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "100")
    await wiring.admin.toggle_game(admin="op", game="mines", enabled=False)
    with pytest.raises(GameDisabled):
        await wiring.games.mines_start(
            user_id=uid, amount=Money.of("10", USDT), mines=3, idempotency_key="m-1"
        )


async def test_set_limits_applies_and_clears(wiring: SimpleNamespace) -> None:
    out = await wiring.admin.set_limits(admin="op", limits={"min_bet": "0.50", "max_bet": "500"})
    assert out == {"min_bet": "0.50", "max_bet": "500"}
    # Clear one override with an explicit None.
    out2 = await wiring.admin.set_limits(admin="op", limits={"min_bet": None})
    assert "min_bet" not in out2 and out2["max_bet"] == "500"


async def test_set_limits_rejects_garbage_and_negative(wiring: SimpleNamespace) -> None:
    with pytest.raises(GameRoundError):
        await wiring.admin.set_limits(admin="op", limits={"max_bet": "not-a-number"})
    with pytest.raises(GameRoundError):
        await wiring.admin.set_limits(admin="op", limits={"max_bet": "-1"})


async def test_clear_withdrawals_halt(wiring: SimpleNamespace) -> None:
    await wiring.operator_config.halt_withdrawals("ledger_drift:1")
    assert await wiring.operator_config.withdrawals_halted() is True
    halted = await wiring.admin.clear_withdrawals_halt(admin="op")
    assert halted is False
    assert await wiring.operator_config.withdrawals_halted() is False

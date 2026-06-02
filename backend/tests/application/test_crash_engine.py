"""Deterministic crash-engine tests (fake clock/sleep) + crash money paths."""

from __future__ import annotations

import json
from collections.abc import Awaitable, Callable
from decimal import Decimal
from types import SimpleNamespace
from typing import Any

from app.domain.games.crash import compute_crash_point
from app.domain.ledger import HOUSE, AccountRef
from app.domain.money import Currency, Money
from app.presentation.worker.crash_engine import CrashEngine, multiplier_at

USDT = Currency.USDT


def test_multiplier_curve_monotonic() -> None:
    prev = Decimal(0)
    for t in range(0, 30):
        m = multiplier_at(float(t), 0.12)
        assert m >= prev
        prev = m
    assert multiplier_at(0.0, 0.12) >= Decimal("1.00")


class _CapturePubSub:
    def __init__(self) -> None:
        self.messages: list[dict[str, Any]] = []

    async def publish(self, channel: str, message: str) -> None:
        self.messages.append(json.loads(message))


class _NoRedis:
    async def lpop(self, key: str) -> None:
        return None

    async def rpush(self, key: str, value: str) -> int:
        return 1


class _StepMonotonic:
    def __init__(self, step: float = 4.0) -> None:
        self._t = 0.0
        self._step = step

    def __call__(self) -> float:
        cur = self._t
        self._t += self._step
        return cur


class _EngineContainer:
    def __init__(self, wiring: SimpleNamespace, pubsub: _CapturePubSub) -> None:
        self.settings = wiring.settings
        self.uow_factory = wiring.uowf
        self.crash_bets = wiring.crash_bets
        self.pubsub = pubsub
        self.redis = _NoRedis()
        self.clock = wiring.clock


async def test_run_round_publishes_verifiable_result(wiring: SimpleNamespace) -> None:
    pubsub = _CapturePubSub()
    engine = CrashEngine(
        _EngineContainer(wiring, pubsub),  # type: ignore[arg-type]
        sleep=_noop_sleep,
        monotonic=_StepMonotonic(),
    )
    await engine.run_round()

    types = [m["type"] for m in pubsub.messages]
    assert "round_state" in types and "round_result" in types
    result = next(m for m in pubsub.messages if m["type"] == "round_result")
    # the published crash point must equal the value derivable from the revealed seed
    recomputed = compute_crash_point(result["server_seed"], result["round_id"])
    assert Decimal(result["crash_point"]) == recomputed
    # round is settled in the DB
    assert wiring.db.crash_rounds[result["round_id"]]["status"] == "settled"


async def test_crash_bet_loss_goes_to_house(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "100")
    async with wiring.uowf() as uow:
        cr = await uow.crash.create_round("ab" * 32, "h" * 64, Decimal("3.00"), None)
        await uow.commit()
    await wiring.crash_bets.place_bet(
        round_id=cr.id, user_id=uid, amount=Money.of("10", USDT), auto_cashout=None
    )
    bal_after_bet = await wiring.uowf().ledger.balance(AccountRef.user(uid), USDT)
    assert bal_after_bet == Money.of("190", USDT)  # 200 - 10 staked

    await wiring.crash_bets.settle_losers(round_id=cr.id)
    house = await wiring.uowf().ledger.balance(HOUSE, USDT)
    assert house == Money.of("10", USDT)  # stake became house GGR


async def test_crash_cashout_pays_user(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "100")
    async with wiring.uowf() as uow:
        cr = await uow.crash.create_round("cd" * 32, "g" * 64, Decimal("5.00"), None)
        await uow.commit()
    bet_id = await wiring.crash_bets.place_bet(
        round_id=cr.id, user_id=uid, amount=Money.of("10", USDT), auto_cashout=None
    )
    payout = await wiring.crash_bets.cash_out(
        round_id=cr.id,
        user_id=uid,
        bet_id=bet_id,
        stake=Money.of("10", USDT),
        multiplier=Decimal("2.00"),
    )
    assert payout == Money.of("20", USDT)
    bal = await wiring.uowf().ledger.balance(AccountRef.user(uid), USDT)
    assert bal == Money.of("210", USDT)  # 200 - 10 + 20


async def _noop_sleep(_seconds: float) -> None:
    return None

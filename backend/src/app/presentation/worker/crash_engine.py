"""Authoritative crash engine — the single process that owns round lifecycle.

One loop per process: betting → running → crashed → settle. The crash point is
committed before the round (``seed_hash = sha256(server_seed)``) and derived from
the round's id (``crash_point(server_seed, round_id)``), so any past round verifies
from its revealed seed. Ticks are published to Redis pub/sub; player cash-outs
arrive over a Redis list and are settled at the live multiplier here — never by the
client. The growth function and crash math are pure, so the engine is deterministic
under injected clock/sleep (see tests).
"""

from __future__ import annotations

import json
import math
import time
from collections.abc import Awaitable, Callable
from decimal import Decimal
from typing import Any

from app.domain.fairness import generate_server_seed, seed_commitment
from app.domain.games.crash import compute_crash_point
from app.domain.money import Currency, Money
from app.infrastructure import metrics
from app.infrastructure.container import Container
from app.infrastructure.logging import get_logger

logger = get_logger("aurum.crash_engine")
CRASH_CHANNEL = "crash"
CRASH_CMD_LIST = "crash:cmd"
USDT = Currency.USDT

SleepFn = Callable[[float], Awaitable[None]]
MonotonicFn = Callable[[], float]


def multiplier_at(elapsed: float, growth: float) -> Decimal:
    """Pure growth curve: ``m = e^(growth · elapsed)``, floored to 2 dp, ≥ 1.00."""
    raw = math.exp(growth * max(elapsed, 0.0))
    cents = int(raw * 100)
    return Decimal(cents) / Decimal(100)


class CrashEngine:
    def __init__(
        self,
        container: Container,
        *,
        sleep: SleepFn,
        monotonic: MonotonicFn = time.monotonic,
    ) -> None:
        self._c = container
        self._s = container.settings
        self._sleep = sleep
        self._monotonic = monotonic
        self._prev_hash: str | None = None
        self._crash_bets = container.crash_bets

    async def _publish(self, message: dict[str, Any]) -> None:
        await self._c.pubsub.publish(CRASH_CHANNEL, json.dumps(message))

    async def _drain_cashout_commands(self) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        while True:
            raw = await self._c.redis.lpop(CRASH_CMD_LIST)  # type: ignore[misc]
            if raw is None:
                return out
            try:
                out.append(json.loads(raw))
            except json.JSONDecodeError:
                continue

    async def run_forever(self) -> None:
        logger.info("crash_engine_started")
        while True:
            try:
                await self.run_round()
            except Exception as exc:
                logger.error("crash_round_error", error=str(exc))
                await self._sleep(1.0)

    async def run_round(self) -> None:
        server_seed = generate_server_seed()
        seed_hash = seed_commitment(server_seed)

        async with self._c.uow_factory() as uow:
            row = await uow.crash.create_round(
                server_seed, seed_hash, Decimal("1.00"), self._prev_hash
            )
            round_id = row.id
            crash_point = compute_crash_point(server_seed, round_id)
            await uow.crash.set_crash_point(round_id, crash_point)
            recent = await uow.crash.recent_points(15)
            await uow.commit()

        # --- betting phase ---
        await self._publish(
            {
                "type": "round_state",
                "phase": "betting",
                "round_id": round_id,
                "server_seed_hash": seed_hash,
                "history": [str(x) for x in recent],
                "countdown": self._s.crash_betting_seconds,
            }
        )
        await self._sleep(self._s.crash_betting_seconds)

        # --- running phase ---
        async with self._c.uow_factory() as uow:
            await uow.crash.set_status(round_id, "running")
            bets = await uow.crash.active_bets(round_id)
            await uow.commit()
        auto: dict[int, dict[str, Any]] = {
            int(b["user_id"]): b for b in bets if b.get("auto_cashout")
        }
        stakes: dict[int, Money] = {int(b["user_id"]): Money.of(b["amount"], USDT) for b in bets}
        bet_ids: dict[int, int] = {int(b["user_id"]): int(b["id"]) for b in bets}
        cashed: set[int] = set()
        await self._publish({"type": "round_state", "phase": "running", "round_id": round_id})

        tick = self._s.crash_tick_ms / 1000.0
        t0 = self._monotonic()
        while True:
            elapsed = self._monotonic() - t0
            m = multiplier_at(elapsed, self._s.crash_growth_rate)
            if m >= crash_point:
                metrics.observe_crash_round(elapsed)
                break
            await self._publish({"type": "tick", "round_id": round_id, "multiplier": str(m)})

            # auto cash-outs
            for uid, b in auto.items():
                if uid in cashed:
                    continue
                if Decimal(str(b["auto_cashout"])) <= m:
                    await self._settle_cashout(
                        round_id, uid, bet_ids[uid], stakes[uid], m, auto=True
                    )
                    cashed.add(uid)
            # manual cash-out commands
            for cmd in await self._drain_cashout_commands():
                uid = int(cmd.get("user_id", -1))
                same_round = int(cmd.get("round_id", -1)) == round_id
                if uid in stakes and uid not in cashed and same_round:
                    await self._settle_cashout(
                        round_id, uid, bet_ids[uid], stakes[uid], m, auto=False
                    )
                    cashed.add(uid)
            await self._sleep(tick)

        # --- crash ---
        await self._publish(
            {
                "type": "round_result",
                "round_id": round_id,
                "crash_point": str(crash_point),
                "server_seed": server_seed,
                "hash": seed_hash,
            }
        )
        await self._crash_bets.settle_losers(round_id=round_id)
        async with self._c.uow_factory() as uow:
            await uow.crash.set_status(round_id, "settled")
            await uow.commit()
        self._prev_hash = seed_hash
        await self._sleep(self._s.crash_settle_seconds)

    async def _settle_cashout(
        self, round_id: int, user_id: int, bet_id: int, stake: Money, m: Decimal, *, auto: bool
    ) -> None:
        payout = await self._crash_bets.cash_out(
            round_id=round_id, user_id=user_id, bet_id=bet_id, stake=stake, multiplier=m
        )
        await self._publish(
            {
                "type": "cashout",
                "round_id": round_id,
                "user_id": user_id,
                "multiplier": str(m),
                "payout": str(payout.amount),
                "auto": auto,
            }
        )

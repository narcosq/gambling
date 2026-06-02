"""Responsible-gaming use cases: set limits, self-exclude."""

from __future__ import annotations

from datetime import timedelta

from app.application.ports import Clock, UnitOfWorkFactory
from app.domain.errors import InvalidBet
from app.domain.money import Currency, Money
from app.domain.responsible_gaming import RGLimits


class RGService:
    def __init__(self, uow_factory: UnitOfWorkFactory, clock: Clock) -> None:
        self._uow = uow_factory
        self._clock = clock
        self._cur = Currency.USDT

    async def set_limits(
        self,
        *,
        user_id: int,
        deposit_daily: str | None,
        loss_daily: str | None,
        wager_daily: str | None,
        session_minutes: int | None,
    ) -> None:
        def money(v: str | None) -> Money | None:
            return Money.of(v, self._cur) if v is not None and v != "" else None

        limits = RGLimits(
            deposit_daily=money(deposit_daily),
            loss_daily=money(loss_daily),
            wager_daily=money(wager_daily),
            session_minutes=session_minutes,
        )
        async with self._uow() as uow:
            current = await uow.rg.get_limits(user_id)
            # preserve an existing active self-exclusion
            limits = RGLimits(
                deposit_daily=limits.deposit_daily,
                loss_daily=limits.loss_daily,
                wager_daily=limits.wager_daily,
                session_minutes=limits.session_minutes,
                self_excluded_until=current.self_excluded_until,
            )
            await uow.rg.set_limits(user_id, limits)
            await uow.audit.record(
                actor=f"user:{user_id}",
                action="rg_set_limits",
                entity="user",
                entity_id=str(user_id),
                data={
                    "deposit_daily": deposit_daily,
                    "loss_daily": loss_daily,
                    "wager_daily": wager_daily,
                    "session_minutes": session_minutes,
                },
            )
            await uow.commit()

    async def self_exclude(self, *, user_id: int, days: int) -> None:
        if days < 1:
            raise InvalidBet("self-exclusion must be at least 1 day")
        until = self._clock.now() + timedelta(days=days)
        async with self._uow() as uow:
            await uow.rg.self_exclude(user_id, until)
            await uow.audit.record(
                actor=f"user:{user_id}",
                action="self_exclude",
                entity="user",
                entity_id=str(user_id),
                data={"until": until.isoformat(), "days": days},
            )
            await uow.outbox.enqueue(
                "self_excluded", {"user_id": user_id, "until": until.isoformat()}
            )
            await uow.commit()

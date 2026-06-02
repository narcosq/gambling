"""Crash bet/cashout/settlement use cases (driven by the WS handler + engine).

Outcomes are server-authoritative: the client never reports its own cashout. The
engine settles crashes; a player cashout settles only against the live multiplier
the engine published.
"""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

from app.application.ports import Clock, SessionActivityStore, UnitOfWorkFactory
from app.domain import ledger as L
from app.domain.errors import InsufficientFunds, InvalidBet
from app.domain.money import Currency, Money
from app.domain.responsible_gaming import check_bet, check_session_minutes
from app.infrastructure.config import Settings

_DAY = timedelta(days=1)


class CrashBetService:
    def __init__(
        self,
        uow_factory: UnitOfWorkFactory,
        settings: Settings,
        clock: Clock,
        session_activity: SessionActivityStore | None = None,
    ) -> None:
        self._uow = uow_factory
        self._s = settings
        self._clock = clock
        self._activity = session_activity
        self._cur = Currency.USDT

    async def place_bet(
        self, *, round_id: int, user_id: int, amount: Money, auto_cashout: Decimal | None
    ) -> int:
        if amount.amount < self._s.min_bet or amount.amount > self._s.max_bet:
            raise InvalidBet(f"bet must be between {self._s.min_bet} and {self._s.max_bet}")
        if auto_cashout is not None and auto_cashout < Decimal("1.01"):
            raise InvalidBet("auto cash-out must be at least 1.01×")
        async with self._uow() as uow:
            user = await uow.users.get(user_id)
            if user is None or not user.can_bet:
                raise InvalidBet("account cannot bet")
            now = self._clock.now()
            limits = await uow.rg.get_limits(user_id)
            totals = await uow.ledger.daily_totals(user_id, now - _DAY, self._cur)
            check_bet(limits, totals, amount, now)
            if self._activity is not None:
                minutes = await self._activity.session_minutes(user_id, now)
                check_session_minutes(limits, minutes)
                await self._activity.touch(user_id, now)

            balance = await uow.ledger.balance(L.AccountRef.user(user_id), self._cur)
            if balance < amount:
                raise InsufficientFunds("balance too low for crash bet")

            bet_id = await uow.crash.place_bet(round_id, user_id, amount, auto_cashout)
            await uow.ledger.post(
                L.build_bet(
                    user_id,
                    amount,
                    f"crash-bet:{round_id}:{user_id}",
                    reference=f"crash:{round_id}",
                ),
                lock_user=user_id,
            )
            await uow.commit()
            return bet_id

    async def cash_out(
        self, *, round_id: int, user_id: int, bet_id: int, stake: Money, multiplier: Decimal
    ) -> Money:
        payout = stake.scale(multiplier).to_ledger()
        async with self._uow() as uow:
            await uow.crash.cash_out(bet_id, multiplier, payout)
            await uow.ledger.post(
                L.build_settle(
                    user_id,
                    stake,
                    payout,
                    f"crash-cashout:{round_id}:{user_id}",
                    reference=f"crash:{round_id}",
                ),
                lock_user=user_id,
            )
            await uow.audit.record(
                actor=f"user:{user_id}",
                action="crash_cashout",
                entity="crash_round",
                entity_id=str(round_id),
                data={"multiplier": str(multiplier), "payout": str(payout.amount)},
            )
            await uow.commit()
            return payout

    async def settle_losers(self, *, round_id: int) -> None:
        """At crash, every still-active bet loses its escrowed stake to the house."""
        async with self._uow() as uow:
            bets = await uow.crash.active_bets(round_id)
            for bet in bets:
                stake = Money.of(str(bet["amount"]), self._cur)
                await uow.ledger.post(
                    L.build_settle(
                        int(bet["user_id"]),
                        stake,
                        Money.zero(self._cur),
                        f"crash-loss:{round_id}:{bet['user_id']}",
                        reference=f"crash:{round_id}",
                    ),
                    lock_user=int(bet["user_id"]),
                )
            await uow.crash.mark_lost(round_id)
            await uow.commit()

"""Account use cases: GetMe (ledger-projected balances) and age acknowledgement."""

from __future__ import annotations

from app.application.dto import MeView
from app.application.ports import Clock, SessionActivityStore, UnitOfWorkFactory
from app.domain.money import Money
from app.domain.responsible_gaming import RGLimits


def _rg_to_dict(limits: RGLimits) -> dict[str, object]:
    def s(m: Money | None) -> str | None:
        return str(m.amount) if m is not None else None

    return {
        "deposit_daily": s(limits.deposit_daily),
        "loss_daily": s(limits.loss_daily),
        "wager_daily": s(limits.wager_daily),
        "session_minutes": limits.session_minutes,
        "self_excluded_until": (
            limits.self_excluded_until.isoformat()
            if limits.self_excluded_until is not None
            else None
        ),
    }


class AccountService:
    def __init__(
        self,
        uow_factory: UnitOfWorkFactory,
        clock: Clock,
        session_activity: SessionActivityStore | None = None,
        reality_check_minutes: int = 0,
    ) -> None:
        self._uow = uow_factory
        self._clock = clock
        self._activity = session_activity
        # Account-wide reality-check cadence (operator config). Surfaced on /api/me as
        # informational; reminders are delivered globally by the reality-check worker.
        self._reality_check_minutes = reality_check_minutes

    async def get_me(self, user_id: int) -> MeView:
        async with self._uow() as uow:
            user = await uow.users.get(user_id)
            if user is None:
                raise LookupError("user not found")
            balances = await uow.ledger.balances_for_user(user_id)
            seed = await uow.fairness.get_active(user_id)
            limits = await uow.rg.get_limits(user_id)
            two_factor = await uow.users.get_two_factor(user_id)
        # Project real continuous-session minutes from the activity store (RG control).
        session_minutes = 0
        if self._activity is not None:
            session_minutes = await self._activity.session_minutes(user_id, self._clock.now())
        return MeView(
            user=user,
            balances=balances,
            active_seed_hash=seed.server_seed_hash if seed else "",
            rg_limits=_rg_to_dict(limits),
            session_minutes_today=session_minutes,
            two_factor_enabled=two_factor.enabled,
            reality_check_minutes=self._reality_check_minutes,
        )

    async def acknowledge_age(self, user_id: int) -> None:
        async with self._uow() as uow:
            await uow.users.set_age_ack(user_id, self._clock.now())
            await uow.commit()

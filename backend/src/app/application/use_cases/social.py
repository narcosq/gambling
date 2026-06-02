"""Social use cases: leaderboard and per-user history."""

from __future__ import annotations

from app.application.dto import HistoryEntry, LeaderboardEntry
from app.application.ports import UnitOfWorkFactory
from app.domain.money import Currency


class SocialService:
    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow = uow_factory

    async def leaderboard(
        self, *, window: str = "week", metric: str = "profit", limit: int = 25
    ) -> list[LeaderboardEntry]:
        window = window if window in ("day", "week", "all") else "week"
        metric = metric if metric in ("profit", "wager") else "profit"
        async with self._uow() as uow:
            return await uow.stats.leaderboard(window, metric, limit)

    async def history(
        self, *, user_id: int, game: str | None = None, cursor: int | None = None, limit: int = 30
    ) -> list[HistoryEntry]:
        async with self._uow() as uow:
            return await uow.rounds.history(user_id, game, cursor, limit)

    async def house_pnl(self) -> dict[str, str]:
        async with self._uow() as uow:
            pnl = await uow.stats.house_pnl(Currency.USDT)
        return {k: str(v.amount) for k, v in pnl.items()}

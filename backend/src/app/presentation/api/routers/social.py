"""Social + responsible-gaming routers: leaderboard, history, limits, self-exclude."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query

from app.presentation.api.deps import ContainerDep, UserId
from app.presentation.api.schemas import (
    RGLimitsReq,
    SelfExcludeReq,
    history_json,
    leaderboard_json,
)

router = APIRouter(prefix="/api", tags=["social"])


@router.get("/leaderboard")
async def leaderboard(
    container: ContainerDep,
    window: Annotated[str, Query()] = "week",
    metric: Annotated[str, Query()] = "profit",
) -> dict[str, object]:
    entries = await container.social.leaderboard(window=window, metric=metric)
    return {"window": window, "metric": metric, "entries": [leaderboard_json(e) for e in entries]}


@router.get("/history")
async def history(
    user_id: UserId,
    container: ContainerDep,
    game: Annotated[str | None, Query()] = None,
    cursor: Annotated[int | None, Query()] = None,
) -> dict[str, object]:
    entries = await container.social.history(user_id=user_id, game=game, cursor=cursor)
    next_cursor = entries[-1].round_id if entries else None
    return {"entries": [history_json(h) for h in entries], "next_cursor": next_cursor}


@router.post("/rg/limits")
async def set_limits(req: RGLimitsReq, user_id: UserId, container: ContainerDep) -> dict[str, bool]:
    await container.rg.set_limits(
        user_id=user_id,
        deposit_daily=req.deposit_daily,
        loss_daily=req.loss_daily,
        wager_daily=req.wager_daily,
        session_minutes=req.session_minutes,
    )
    return {"ok": True}


@router.post("/rg/self-exclude")
async def self_exclude(
    req: SelfExcludeReq, user_id: UserId, container: ContainerDep
) -> dict[str, bool]:
    await container.rg.self_exclude(user_id=user_id, days=req.days)
    return {"ok": True}

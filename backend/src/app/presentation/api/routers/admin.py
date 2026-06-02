"""Lightweight admin/operator routers: review queue, approve/reject, house P&L.

Protected by a static admin token header (``X-Admin-Token``) — a placeholder for a
real operator-auth integration, kept out of the player JWT surface.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Header

from app.domain.errors import AuthError
from app.presentation.api.deps import ContainerDep
from app.presentation.api.schemas import tx_json

router = APIRouter(prefix="/api/admin", tags=["admin"])

_ADMIN_TOKEN = "aurum-admin-dev-token"


def _check(token: str | None) -> None:
    if token != _ADMIN_TOKEN:
        raise AuthError("admin token required")


@router.get("/withdrawals/review")
async def review_queue(
    container: ContainerDep, x_admin_token: Annotated[str | None, Header()] = None
) -> dict[str, object]:
    _check(x_admin_token)
    rows = await container.admin.review_queue()
    return {"queue": [tx_json(t) for t in rows]}


@router.post("/withdrawals/{withdrawal_id}/approve")
async def approve(
    withdrawal_id: int,
    container: ContainerDep,
    x_admin_token: Annotated[str | None, Header()] = None,
) -> dict[str, str]:
    _check(x_admin_token)
    status = await container.admin.approve_withdrawal(admin="admin", withdrawal_id=withdrawal_id)
    return {"status": status}


@router.post("/withdrawals/{withdrawal_id}/reject")
async def reject(
    withdrawal_id: int,
    container: ContainerDep,
    x_admin_token: Annotated[str | None, Header()] = None,
) -> dict[str, str]:
    _check(x_admin_token)
    status = await container.admin.reject_withdrawal(admin="admin", withdrawal_id=withdrawal_id)
    return {"status": status}


@router.get("/pnl")
async def pnl(
    container: ContainerDep, x_admin_token: Annotated[str | None, Header()] = None
) -> dict[str, str]:
    _check(x_admin_token)
    return await container.admin.house_pnl()

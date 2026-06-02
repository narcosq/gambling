"""Lightweight admin/operator routers: review queue, approve/reject, house P&L.

Protected by an env-configured admin token header (``X-Admin-Token``), compared in
constant time against ``AURUM_ADMIN_TOKEN``. This is a placeholder for a real
operator-auth integration, kept out of the player JWT surface. In prod the token
MUST be set to a non-default secret; otherwise the surface refuses to serve.
"""

from __future__ import annotations

import hmac
from typing import Annotated

from fastapi import APIRouter, Header
from pydantic import BaseModel

from app.domain.errors import AuthError, DomainError
from app.infrastructure.container import Container
from app.presentation.api.deps import ContainerDep
from app.presentation.api.schemas import tx_json

router = APIRouter(prefix="/api/admin", tags=["admin"])


class GameToggleReq(BaseModel):
    enabled: bool


class LimitsReq(BaseModel):
    # Each field, when present, sets the override; an explicit ``null`` clears it.
    # Strings are parsed to Decimal in the use case (never float).
    min_bet: str | None = None
    max_bet: str | None = None
    max_withdrawal: str | None = None


_DEV_ADMIN_TOKEN = "aurum-admin-dev-token"


class AdminMisconfigured(DomainError):
    """The admin token is unset or left at its insecure default in a prod environment."""

    code = "admin_misconfigured"
    http_status = 500


def _check(container: Container, presented: str | None) -> None:
    """Constant-time admin-token check; refuses an insecure config in prod."""
    expected = container.settings.admin_token.get_secret_value()
    if container.settings.is_prod and (not expected or expected == _DEV_ADMIN_TOKEN):
        raise AdminMisconfigured("admin token not configured for production")
    if not expected:
        raise AdminMisconfigured("admin token not configured")
    if presented is None or not hmac.compare_digest(presented, expected):
        raise AuthError("admin token required")


@router.get("/withdrawals/review")
async def review_queue(
    container: ContainerDep, x_admin_token: Annotated[str | None, Header()] = None
) -> dict[str, object]:
    _check(container, x_admin_token)
    rows = await container.admin.review_queue()
    return {"queue": [tx_json(t) for t in rows]}


@router.post("/withdrawals/{withdrawal_id}/approve")
async def approve(
    withdrawal_id: int,
    container: ContainerDep,
    x_admin_token: Annotated[str | None, Header()] = None,
) -> dict[str, str]:
    _check(container, x_admin_token)
    status = await container.admin.approve_withdrawal(admin="admin", withdrawal_id=withdrawal_id)
    return {"status": status}


@router.post("/withdrawals/{withdrawal_id}/reject")
async def reject(
    withdrawal_id: int,
    container: ContainerDep,
    x_admin_token: Annotated[str | None, Header()] = None,
) -> dict[str, str]:
    _check(container, x_admin_token)
    status = await container.admin.reject_withdrawal(admin="admin", withdrawal_id=withdrawal_id)
    return {"status": status}


@router.get("/pnl")
async def pnl(
    container: ContainerDep, x_admin_token: Annotated[str | None, Header()] = None
) -> dict[str, str]:
    _check(container, x_admin_token)
    return await container.admin.house_pnl()


# --- operator runtime controls ---------------------------------------------
@router.get("/config")
async def get_config(
    container: ContainerDep, x_admin_token: Annotated[str | None, Header()] = None
) -> dict[str, object]:
    """Current operator config: per-game enabled flags, limit overrides, breaker."""
    _check(container, x_admin_token)
    return await container.admin.get_config()


@router.post("/games/{game}/toggle")
async def toggle_game(
    game: str,
    req: GameToggleReq,
    container: ContainerDep,
    x_admin_token: Annotated[str | None, Header()] = None,
) -> dict[str, object]:
    _check(container, x_admin_token)
    enabled = await container.admin.toggle_game(admin="admin", game=game, enabled=req.enabled)
    return {"game": game, "enabled": enabled}


@router.post("/limits")
async def set_limits(
    req: LimitsReq,
    container: ContainerDep,
    x_admin_token: Annotated[str | None, Header()] = None,
) -> dict[str, str]:
    """Set/clear global limit overrides. Only explicitly supplied fields are applied."""
    _check(container, x_admin_token)
    # Only the fields the caller actually sent: a missing field is left untouched,
    # an explicit ``null`` clears that override.
    supplied: dict[str, str | None] = {name: getattr(req, name) for name in req.model_fields_set}
    return await container.admin.set_limits(admin="admin", limits=supplied)


@router.post("/withdrawals/resume")
async def resume_withdrawals(
    container: ContainerDep, x_admin_token: Annotated[str | None, Header()] = None
) -> dict[str, bool]:
    """Clear the withdrawals circuit-breaker flag (re-enable the payout workers)."""
    _check(container, x_admin_token)
    halted = await container.admin.clear_withdrawals_halt(admin="admin")
    return {"withdrawals_halted": halted}

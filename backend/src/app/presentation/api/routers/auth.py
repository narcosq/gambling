"""Auth & profile routers."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.presentation.api.deps import ContainerDep, UserId, rate_limit_auth
from app.presentation.api.schemas import (
    RefreshRequest,
    TelegramAuthRequest,
    TwoFactorCodeReq,
    me_json,
    two_factor_enrollment_json,
    user_json,
)

router = APIRouter(prefix="/api", tags=["auth"])


@router.post("/auth/telegram", dependencies=[Depends(rate_limit_auth)])
async def auth_telegram(req: TelegramAuthRequest, container: ContainerDep) -> dict[str, object]:
    result = await container.auth.authenticate_telegram(req.init_data)
    return {
        "access_token": result.access_token,
        "refresh_token": result.refresh_token,
        "user": user_json(result.user),
        "is_new": result.is_new,
    }


@router.post("/auth/refresh", dependencies=[Depends(rate_limit_auth)])
async def auth_refresh(req: RefreshRequest, container: ContainerDep) -> dict[str, object]:
    result = await container.auth.refresh(req.refresh_token)
    return {
        "access_token": result.access_token,
        "refresh_token": result.refresh_token,
        "user": user_json(result.user),
    }


@router.get("/me")
async def get_me(user_id: UserId, container: ContainerDep) -> dict[str, object]:
    return me_json(await container.account.get_me(user_id))


@router.post("/me/age-ack")
async def age_ack(user_id: UserId, container: ContainerDep) -> dict[str, bool]:
    await container.account.acknowledge_age(user_id)
    return {"ok": True}


@router.post("/auth/2fa/enroll")
async def two_factor_enroll(user_id: UserId, container: ContainerDep) -> dict[str, object]:
    return two_factor_enrollment_json(await container.two_factor.enroll(user_id))


@router.post("/auth/2fa/enable")
async def two_factor_enable(
    req: TwoFactorCodeReq, user_id: UserId, container: ContainerDep
) -> dict[str, bool]:
    await container.two_factor.enable(user_id, req.code)
    return {"enabled": True}


@router.post("/auth/2fa/disable")
async def two_factor_disable(
    req: TwoFactorCodeReq, user_id: UserId, container: ContainerDep
) -> dict[str, bool]:
    await container.two_factor.disable(user_id, req.code)
    return {"enabled": False}

"""FastAPI dependencies: container access, auth, idempotency key, rate limiting."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Header, Request

from app.domain.errors import AuthError, TooManyRequests
from app.infrastructure.container import Container


def get_container(request: Request) -> Container:
    container: Container = request.app.state.container
    return container


ContainerDep = Annotated[Container, Depends(get_container)]


async def get_current_user_id(
    container: ContainerDep,
    authorization: Annotated[str | None, Header()] = None,
) -> int:
    if not authorization or not authorization.startswith("Bearer "):
        raise AuthError("missing or malformed Authorization header")
    token = authorization.removeprefix("Bearer ").strip()
    claims = container.tokens.decode(token)
    if claims.get("type") != "access":
        raise AuthError("not an access token")
    return int(claims["sub"])


UserId = Annotated[int, Depends(get_current_user_id)]


def get_idempotency_key(
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
) -> str | None:
    return idempotency_key


IdempotencyKey = Annotated[str | None, Depends(get_idempotency_key)]


async def rate_limit_bet(container: ContainerDep, user_id: UserId) -> None:
    ok = await container.rate_limiter.allow(
        f"bet:{user_id}", container.settings.rate_limit_bet_per_min, 60
    )
    if not ok:
        raise TooManyRequests("too many bets — slow down")

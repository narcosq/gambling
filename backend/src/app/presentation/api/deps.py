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


def client_ip(request: Request) -> str:
    """Best-effort client IP, honoring the leftmost ``X-Forwarded-For`` hop.

    Behind a trusted reverse proxy the real client is the first entry of
    ``X-Forwarded-For``; we fall back to the socket peer (``request.client``).
    """
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first = forwarded.split(",")[0].strip()
        if first:
            return first
    client = request.client
    return client.host if client is not None else "unknown"


async def _enforce_ip_limit(container: Container, scope: str, ip: str, limit: int) -> None:
    if not await container.rate_limiter.allow_ip(scope, ip, limit, 60):
        raise TooManyRequests("too many requests — slow down")


async def rate_limit_auth(container: ContainerDep, request: Request) -> None:
    """Per-IP token bucket for the unauthenticated auth endpoints.

    These run before any user is known, so the IP is the only stable identity.
    """
    await _enforce_ip_limit(
        container, "auth", client_ip(request), container.settings.rate_limit_auth_per_min
    )


async def rate_limit_withdraw(container: ContainerDep, user_id: UserId, request: Request) -> None:
    """Per-user *and* per-IP token bucket for withdrawals (money path)."""
    limit = container.settings.rate_limit_withdraw_per_min
    user_ok = await container.rate_limiter.allow(f"withdraw:{user_id}", limit, 60)
    if not user_ok:
        raise TooManyRequests("too many withdrawal requests — slow down")
    await _enforce_ip_limit(container, "withdraw", client_ip(request), limit)

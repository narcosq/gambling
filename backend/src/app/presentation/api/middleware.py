"""HTTP middleware: request-id correlation and idempotency-key replay."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Awaitable, Callable
from uuid import uuid4

import structlog
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.application.ports import IdempotencyStore

_IDEMPOTENT_METHODS = {"POST", "PUT", "PATCH"}
_IDEM_TTL = 60 * 60 * 24  # replay window: 24h

Handler = Callable[[Request], Awaitable[Response]]


class RequestIdMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: Handler) -> Response:
        request_id = request.headers.get("X-Request-ID") or uuid4().hex
        request.state.request_id = request_id
        structlog.contextvars.bind_contextvars(request_id=request_id, path=request.url.path)
        try:
            response = await call_next(request)
        finally:
            structlog.contextvars.clear_contextvars()
        response.headers["X-Request-ID"] = request_id
        return response


class IdempotencyMiddleware(BaseHTTPMiddleware):
    """Cache the first response per (path, key, caller) and replay it verbatim.

    The authoritative dedup is at the use-case/ledger layer; this makes naive client
    retries cheap and side-effect-free at the HTTP edge too.
    """

    def __init__(self, app: object, store: IdempotencyStore) -> None:
        super().__init__(app)  # type: ignore[arg-type]
        self._store = store

    async def dispatch(self, request: Request, call_next: Handler) -> Response:
        key = request.headers.get("Idempotency-Key")
        if request.method not in _IDEMPOTENT_METHODS or not key:
            return await call_next(request)

        caller = hashlib.sha256(request.headers.get("authorization", "").encode()).hexdigest()[:16]
        scope = f"{request.url.path}:{caller}"
        cached = await self._store.get(scope, key)
        if cached is not None:
            payload = json.loads(cached)
            return JSONResponse(
                content=payload["body"],
                status_code=payload["status"],
                headers={"Idempotency-Replayed": "true"},
            )

        response = await call_next(request)
        if 200 <= response.status_code < 300:
            body = b"".join([chunk async for chunk in response.body_iterator])  # type: ignore[attr-defined]
            try:
                parsed = json.loads(body) if body else None
            except json.JSONDecodeError:
                parsed = None
            if parsed is not None:
                await self._store.put(
                    scope,
                    key,
                    json.dumps({"status": response.status_code, "body": parsed}),
                    _IDEM_TTL,
                )
            return Response(
                content=body,
                status_code=response.status_code,
                headers=dict(response.headers),
                media_type=response.media_type,
            )
        return response

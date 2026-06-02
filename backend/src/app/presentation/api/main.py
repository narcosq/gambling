"""FastAPI application factory (REST + WebSocket) and the ``api`` process entrypoint."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from prometheus_client import CONTENT_TYPE_LATEST, CollectorRegistry, Counter, generate_latest

from app.infrastructure.config import Settings, get_settings
from app.infrastructure.container import Container
from app.infrastructure.logging import configure_logging, get_logger
from app.presentation.api.errors import register_error_handlers
from app.presentation.api.middleware import IdempotencyMiddleware, RequestIdMiddleware
from app.presentation.api.routers import admin, auth, fairness, games, social, wallet
from app.presentation.api.ws import crash as crash_ws

logger = get_logger("aurum.api")


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings)
    container = Container(settings)

    registry = CollectorRegistry()
    requests_total = Counter(
        "aurum_http_requests_total", "HTTP requests", ["method", "path"], registry=registry
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.container = container
        app.state.metrics_registry = registry
        if not settings.is_prod:
            # local/dev convenience: ensure schema exists without running Alembic
            await container.create_all()
        logger.info("api_started", env=settings.env)
        try:
            yield
        finally:
            await container.aclose()
            logger.info("api_stopped")

    app = FastAPI(
        title="AURUM Casino API",
        version="1.0.0",
        description="Telegram Mini App crypto casino — provably fair, double-entry ledger.",
        lifespan=lifespan,
    )
    app.state.container = container

    app.add_middleware(IdempotencyMiddleware, store=container.idempotency)
    app.add_middleware(RequestIdMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    register_error_handlers(app)

    for r in (
        auth.router,
        games.router,
        wallet.router,
        fairness.router,
        social.router,
        admin.router,
    ):
        app.include_router(r)
    app.include_router(crash_ws.router)

    @app.get("/health", tags=["ops"])
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/ready", tags=["ops"])
    async def ready() -> dict[str, str]:
        await container.redis.ping()
        return {"status": "ready"}

    @app.get("/metrics", include_in_schema=False)
    async def metrics() -> PlainTextResponse:
        return PlainTextResponse(generate_latest(registry), media_type=CONTENT_TYPE_LATEST)

    @app.middleware("http")
    async def _count(request, call_next):  # type: ignore[no-untyped-def]
        requests_total.labels(request.method, request.url.path).inc()
        return await call_next(request)

    return app


app = create_app()


def run() -> None:
    import uvicorn

    settings = get_settings()
    uvicorn.run(
        "app.presentation.api.main:app",
        host="0.0.0.0",
        port=8000,
        reload=not settings.is_prod,
    )

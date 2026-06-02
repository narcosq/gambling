"""Composition root — constructs adapters and wires the use-case services.

This is the one place infrastructure is instantiated; the presentation layer pulls
ready-made services from here via FastAPI dependencies.
"""

from __future__ import annotations

import redis.asyncio as aioredis
from sqlalchemy.ext.asyncio import AsyncEngine

from app.application.use_cases.account import AccountService
from app.application.use_cases.admin import AdminService
from app.application.use_cases.auth import AuthService, TwoFactorService
from app.application.use_cases.crash import CrashBetService
from app.application.use_cases.deposits import DepositService
from app.application.use_cases.fairness import FairnessService
from app.application.use_cases.games import GameService
from app.application.use_cases.rg import RGService
from app.application.use_cases.social import SocialService
from app.application.use_cases.wallet import WalletService
from app.infrastructure.config import Settings
from app.infrastructure.db.base import (
    Base,
    make_engine,
    make_session_factory,
)
from app.infrastructure.db.uow import SqlAlchemyUoWFactory
from app.infrastructure.redis_ import (
    RedisCursorStore,
    RedisIdempotencyStore,
    RedisOperatorConfig,
    RedisPubSub,
    RedisRateLimiter,
    RedisSessionActivityStore,
    RedisSessionStore,
    make_redis,
)
from app.infrastructure.security import (
    JWTTokenService,
    SystemClock,
    TelegramInitDataValidator,
)
from app.infrastructure.ton import make_ton_port


class Container:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.clock = SystemClock()

        self.engine: AsyncEngine = make_engine(settings.database_url, echo=False)
        self.session_factory = make_session_factory(self.engine)
        self.uow_factory = SqlAlchemyUoWFactory(self.session_factory)

        self.redis: aioredis.Redis = make_redis(settings.redis_url)
        self.idempotency = RedisIdempotencyStore(self.redis)
        self.rate_limiter = RedisRateLimiter(self.redis)
        self.sessions = RedisSessionStore(self.redis)
        self.session_activity = RedisSessionActivityStore(
            self.redis,
            idle_timeout=settings.session_idle_timeout_seconds,
            max_minutes=settings.session_max_minutes,
        )
        self.pubsub = RedisPubSub(self.redis)
        self.cursors = RedisCursorStore(self.redis)
        self.operator_config = RedisOperatorConfig(self.redis)

        self.ton = make_ton_port(settings)
        self.tokens = JWTTokenService(settings)
        self.telegram = TelegramInitDataValidator(settings, self.clock)

        # use-case services
        self.auth = AuthService(
            self.uow_factory,
            settings,
            self.clock,
            self.tokens,
            self.sessions,
            self.telegram,
            self.session_activity,
        )
        self.two_factor = TwoFactorService(self.uow_factory, settings, self.clock)
        self.account = AccountService(
            self.uow_factory,
            self.clock,
            self.session_activity,
            reality_check_minutes=settings.reality_check_minutes,
        )
        self.games = GameService(
            self.uow_factory,
            settings,
            self.clock,
            self.session_activity,
            game_flags=self.operator_config,
        )
        self.fairness = FairnessService(self.uow_factory, self.clock)
        self.wallet = WalletService(self.uow_factory, settings, self.clock, self.ton, self.sessions)
        self.rg = RGService(self.uow_factory, self.clock)
        self.social = SocialService(self.uow_factory)
        self.crash_bets = CrashBetService(
            self.uow_factory, settings, self.clock, self.session_activity
        )
        self.deposits = DepositService(self.uow_factory, settings, self.clock, self.ton)
        self.admin = AdminService(
            self.uow_factory, self.clock, operator_config=self.operator_config
        )

    async def create_all(self) -> None:
        """Create tables directly (local/dev convenience; prod uses Alembic)."""
        async with self.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

    async def aclose(self) -> None:
        await self.redis.aclose()
        await self.engine.dispose()

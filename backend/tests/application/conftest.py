"""Wiring fixtures for use-case tests backed by in-memory fakes."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from types import SimpleNamespace

import pytest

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
from app.infrastructure.security import JWTTokenService, TelegramInitDataValidator
from app.infrastructure.ton.fake import FakeTonAdapter
from tests.fakes import (
    FakeClock,
    FakeDB,
    FakeOperatorConfig,
    FakeSessionActivityStore,
    FakeSessionStore,
    FakeUoWFactory,
)


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
def db() -> FakeDB:
    return FakeDB()


@pytest.fixture
def settings() -> Settings:
    return Settings(env="test")


@pytest.fixture
def ton(settings: Settings) -> FakeTonAdapter:
    return FakeTonAdapter(settings)


@pytest.fixture
def wiring(
    db: FakeDB, clock: FakeClock, settings: Settings, ton: FakeTonAdapter
) -> SimpleNamespace:
    uowf = FakeUoWFactory(db, clock)
    sessions = FakeSessionStore()
    activity = FakeSessionActivityStore(
        idle_timeout=settings.session_idle_timeout_seconds,
        max_minutes=settings.session_max_minutes,
    )
    operator_config = FakeOperatorConfig()
    tokens = JWTTokenService(settings)
    telegram = TelegramInitDataValidator(settings, clock)  # type: ignore[arg-type]
    return SimpleNamespace(
        db=db,
        clock=clock,
        settings=settings,
        ton=ton,
        uowf=uowf,
        tokens=tokens,
        sessions=sessions,
        activity=activity,
        operator_config=operator_config,
        auth=AuthService(uowf, settings, clock, tokens, sessions, telegram, activity),
        two_factor=TwoFactorService(uowf, settings, clock),
        account=AccountService(
            uowf, clock, activity, reality_check_minutes=settings.reality_check_minutes
        ),
        games=GameService(uowf, settings, clock, activity, game_flags=operator_config),
        fairness=FairnessService(uowf, clock),
        wallet=WalletService(uowf, settings, clock, ton, sessions),
        rg=RGService(uowf, clock),
        social=SocialService(uowf),
        crash_bets=CrashBetService(uowf, settings, clock, activity),
        deposits=DepositService(uowf, settings, clock, ton),
        admin=AdminService(uowf, clock, operator_config=operator_config),
    )


@pytest.fixture
def make_user(wiring: SimpleNamespace) -> Callable[..., Awaitable[int]]:
    async def _make(telegram_id: int = 555, username: str = "neo") -> int:
        result = await wiring.auth.authenticate_telegram(f"dev:{telegram_id}:{username}")
        return int(result.user.id)

    return _make


@pytest.fixture
def fund(wiring: SimpleNamespace) -> Callable[..., Awaitable[None]]:
    async def _fund(user_id: int, amount: str) -> None:
        confs = wiring.settings.deposit_confirmations
        wiring.ton.queue_deposit(memo=f"AURUM-{user_id}", amount=amount, confirmations=confs)
        for t in await wiring.ton.list_incoming_jetton_transfers(None):
            await wiring.deposits.ingest_transfer(t)

    return _fund

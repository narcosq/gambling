"""Integration tests against a real Postgres (the same repos the app runs on).

Skipped automatically unless ``AURUM_TEST_DATABASE_URL`` points at a reachable PG.
These exercise the concurrency-critical ledger repo + unit of work — including the
system-account singleton invariant (the NULL-owner uniqueness that a fake can't
catch).

    AURUM_TEST_DATABASE_URL=postgresql+asyncpg://aurum:aurum@localhost:5432/aurum \
        uv run pytest tests/integration -m integration --no-cov
"""

from __future__ import annotations

import os
import uuid
from collections.abc import AsyncIterator

import pytest
import pytest_asyncio
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine

from app.domain import ledger as L
from app.domain.errors import InsufficientFunds
from app.domain.money import Currency, Money
from app.infrastructure.db import models as m
from app.infrastructure.db.base import Base, make_engine, make_session_factory
from app.infrastructure.db.uow import SqlAlchemyUoWFactory

USDT = Currency.USDT
DB_URL = os.getenv("AURUM_TEST_DATABASE_URL")

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(not DB_URL, reason="AURUM_TEST_DATABASE_URL not set"),
]


@pytest_asyncio.fixture
async def engine() -> AsyncIterator[AsyncEngine]:
    eng = make_engine(DB_URL or "", echo=False)
    async with eng.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield eng
    await eng.dispose()


@pytest_asyncio.fixture
async def uow_factory(engine: AsyncEngine) -> SqlAlchemyUoWFactory:
    return SqlAlchemyUoWFactory(make_session_factory(engine))


async def _new_user(uow_factory: SqlAlchemyUoWFactory) -> int:
    async with uow_factory() as uow:
        user = await uow.users.create(
            telegram_id=int(uuid.uuid4().int % 10**12), username="pg", referred_by=None
        )
        await uow.commit()
        return user.id


async def test_signup_bonuses_keep_single_system_account(
    uow_factory: SqlAlchemyUoWFactory, engine: AsyncEngine
) -> None:
    # credit signup bonuses for several users; the BONUS system account (owner_id
    # NULL) must remain a single row despite repeated ON CONFLICT upserts.
    for _ in range(3):
        uid = await _new_user(uow_factory)
        async with uow_factory() as uow:
            await uow.ledger.post(
                L.build_signup_bonus(uid, Money.of("100", USDT), f"bonus:{uid}:{uuid.uuid4()}")
            )
            await uow.commit()

    async with engine.connect() as conn:
        bonus_accounts = (
            await conn.execute(
                select(func.count())
                .select_from(m.AccountModel)
                .where(m.AccountModel.owner_type == "bonus")
            )
        ).scalar_one()
    assert bonus_accounts == 1  # singleton, not one-per-user


async def test_ledger_idempotent_and_conserved(uow_factory: SqlAlchemyUoWFactory) -> None:
    uid = await _new_user(uow_factory)
    async with uow_factory() as uow:
        first = await uow.ledger.post(
            L.build_signup_bonus(uid, Money.of("100", USDT), f"dup:{uid}")
        )
        await uow.commit()
    async with uow_factory() as uow:
        replay = await uow.ledger.post(
            L.build_signup_bonus(uid, Money.of("100", USDT), f"dup:{uid}")
        )
        bal = await uow.ledger.balance(L.AccountRef.user(uid), USDT)
        recon = await uow.ledger.reconcile(USDT)
        await uow.commit()
    assert replay.replayed and not first.replayed
    assert bal == Money.of("100", USDT)  # not double-credited
    assert recon["total"].to_ledger().is_zero


async def test_non_negative_user_balance(uow_factory: SqlAlchemyUoWFactory) -> None:
    uid = await _new_user(uow_factory)
    async with uow_factory() as uow:
        with pytest.raises(InsufficientFunds):
            await uow.ledger.post(
                L.build_bet(uid, Money.of("50", USDT), f"bet:{uid}", reference="x"),
                lock_user=uid,
            )

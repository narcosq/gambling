"""SQLAlchemy unit of work — one use case == one DB transaction."""

from __future__ import annotations

from types import TracebackType

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.application.ports import (
    AuditRepository,
    CrashRepository,
    DepositRepository,
    FairnessRepository,
    LedgerRepository,
    OutboxRepository,
    RGRepository,
    RoundRepository,
    StatsRepository,
    UnitOfWork,
    UserRepository,
    WithdrawalAddressRepository,
    WithdrawalRepository,
)
from app.infrastructure.db.repositories import (
    FairnessRepo,
    LedgerRepo,
    RoundRepo,
    UserRepo,
)
from app.infrastructure.db.repositories2 import (
    AuditRepo,
    CrashRepo,
    DepositRepo,
    OutboxRepo,
    RGRepo,
    StatsRepo,
    WithdrawalAddressRepo,
    WithdrawalRepo,
)


class SqlAlchemyUnitOfWork:
    """Concrete unit of work. Repositories share a single ``AsyncSession``."""

    users: UserRepository
    ledger: LedgerRepository
    fairness: FairnessRepository
    rounds: RoundRepository
    crash: CrashRepository
    deposits: DepositRepository
    withdrawals: WithdrawalRepository
    withdrawal_addresses: WithdrawalAddressRepository
    outbox: OutboxRepository
    rg: RGRepository
    audit: AuditRepository
    stats: StatsRepository

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._sf = session_factory
        self._session: AsyncSession | None = None

    async def __aenter__(self) -> UnitOfWork:
        session = self._sf()
        self._session = session
        self.users = UserRepo(session)
        self.ledger = LedgerRepo(session)
        self.fairness = FairnessRepo(session)
        self.rounds = RoundRepo(session)
        self.crash = CrashRepo(session)
        self.deposits = DepositRepo(session)
        self.withdrawals = WithdrawalRepo(session)
        self.withdrawal_addresses = WithdrawalAddressRepo(session)
        self.outbox = OutboxRepo(session)
        self.rg = RGRepo(session)
        self.audit = AuditRepo(session)
        self.stats = StatsRepo(session)
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        assert self._session is not None
        try:
            if exc_type is not None:
                await self._session.rollback()
        finally:
            await self._session.close()
            self._session = None

    async def commit(self) -> None:
        assert self._session is not None
        await self._session.commit()

    async def rollback(self) -> None:
        assert self._session is not None
        await self._session.rollback()


class SqlAlchemyUoWFactory:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._sf = session_factory

    def __call__(self) -> UnitOfWork:
        return SqlAlchemyUnitOfWork(self._sf)

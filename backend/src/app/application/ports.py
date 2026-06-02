"""Ports — the typed `Protocol` interfaces the application depends on.

Infrastructure implements these (SQLAlchemy repos, Redis, the TON adapter); tests
provide in-memory fakes. Dependencies point inward: nothing here imports a
framework. Repositories return domain objects / DTOs, never ORM rows.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from types import TracebackType
from typing import Any, Protocol, runtime_checkable

from app.application.dto import (
    Balance,
    HistoryEntry,
    LeaderboardEntry,
    TxView,
)
from app.domain.entities import (
    DepositStatus,
    User,
    UserStatus,
    WithdrawalStatus,
)
from app.domain.ledger import AccountRef, LedgerTransaction
from app.domain.money import Currency, Money
from app.domain.responsible_gaming import DailyTotals, RGLimits


# --- infrastructure ports ---------------------------------------------------
class Clock(Protocol):
    def now(self) -> datetime: ...


class TokenService(Protocol):
    def issue_access(self, user_id: int) -> str: ...
    def issue_refresh(self, user_id: int, session_id: str) -> str: ...
    def decode(self, token: str) -> dict[str, Any]: ...


@dataclass(frozen=True, slots=True)
class TelegramIdentity:
    telegram_id: int
    username: str | None
    first_name: str | None
    start_param: str | None


class TelegramAuthenticator(Protocol):
    """Validates Telegram ``initData`` (HMAC + freshness) → identity, or raises."""

    def validate(self, init_data: str) -> TelegramIdentity: ...


class IdempotencyStore(Protocol):
    async def get(self, scope: str, key: str) -> str | None: ...
    async def put(self, scope: str, key: str, response: str, ttl: int) -> None: ...


class RateLimiter(Protocol):
    async def allow(self, key: str, limit: int, window_seconds: int) -> bool: ...


class SessionStore(Protocol):
    async def create(self, user_id: int, ttl: int) -> str: ...
    async def is_valid(self, user_id: int, session_id: str) -> bool: ...
    async def revoke(self, user_id: int, session_id: str) -> None: ...


class PubSub(Protocol):
    async def publish(self, channel: str, message: str) -> None: ...
    def subscribe(self, channel: str) -> AsyncMessageIterator: ...


class AsyncMessageIterator(Protocol):
    def __aiter__(self) -> AsyncMessageIterator: ...
    async def __anext__(self) -> str: ...
    async def aclose(self) -> None: ...


@dataclass(frozen=True, slots=True)
class IncomingTransfer:
    tx_hash: str
    amount: Money
    memo: str | None
    confirmations: int
    sender: str | None


@dataclass(frozen=True, slots=True)
class BroadcastResult:
    tx_hash: str
    ok: bool
    error: str | None = None


class TonPort(Protocol):
    """All chain access goes through here; a fake implements it for tests/local."""

    async def hot_wallet_balance(self) -> Money: ...
    async def list_incoming_jetton_transfers(
        self, since_lt: int | None
    ) -> list[IncomingTransfer]: ...
    async def confirmations(self, tx_hash: str) -> int: ...
    async def send_jetton(
        self, to_address: str, amount: Money, memo: str | None
    ) -> BroadcastResult: ...
    def is_valid_address(self, address: str) -> bool: ...


# --- repositories -----------------------------------------------------------
class UserRepository(Protocol):
    async def get(self, user_id: int) -> User | None: ...
    async def get_by_telegram_id(self, telegram_id: int) -> User | None: ...
    async def create(
        self, telegram_id: int, username: str | None, referred_by: int | None
    ) -> User: ...
    async def set_status(self, user_id: int, status: UserStatus) -> None: ...
    async def set_age_ack(self, user_id: int, when: datetime) -> None: ...


@dataclass(frozen=True, slots=True)
class PostedTransaction:
    id: int
    idempotency_key: str
    replayed: bool


class LedgerRepository(Protocol):
    async def post(
        self, txn: LedgerTransaction, *, lock_user: int | None = None
    ) -> PostedTransaction:
        """Persist a balanced transaction idempotently.

        Locks the relevant account rows (``SELECT … FOR UPDATE``) for concurrency
        safety, updates the cached ``account_balances`` projection inside the same
        DB transaction, and is idempotent on ``idempotency_key`` (replaying returns
        the existing transaction without new entries).
        """
        ...

    async def balance(self, ref: AccountRef, currency: Currency) -> Money: ...
    async def balances_for_user(self, user_id: int) -> list[Balance]: ...
    async def system_balance(self, ref: AccountRef, currency: Currency) -> Money: ...
    async def daily_totals(
        self, user_id: int, since: datetime, currency: Currency
    ) -> DailyTotals: ...
    async def reconcile(self, currency: Currency) -> dict[str, Money]: ...


@dataclass(frozen=True, slots=True)
class SeedRow:
    id: int
    user_id: int
    server_seed_hex: str
    server_seed_hash: str
    client_seed: str
    nonce: int
    active: bool
    revealed_at: datetime | None


class FairnessRepository(Protocol):
    async def get_active(self, user_id: int) -> SeedRow | None: ...
    async def create_active(
        self, user_id: int, server_seed_hex: str, server_seed_hash: str, client_seed: str
    ) -> SeedRow: ...
    async def reserve_nonce(self, user_id: int) -> SeedRow:
        """Return the active seed and atomically reserve (increment) its nonce."""
        ...

    async def set_client_seed(self, user_id: int, client_seed: str) -> SeedRow: ...
    async def rotate(
        self, user_id: int, new_server_seed_hex: str, new_hash: str, when: datetime
    ) -> tuple[SeedRow, SeedRow]:
        """Reveal the active seed and issue a fresh one. Returns (revealed, new)."""
        ...


@dataclass(frozen=True, slots=True)
class RoundRow:
    id: int
    user_id: int
    game: str
    bet_amount: Money
    seed_id: int
    client_seed: str
    nonce: int
    params: dict[str, Any]
    result: dict[str, Any]
    payout: Money
    multiplier: Decimal
    status: str
    created_at: datetime
    server_seed_hash: str


class RoundRepository(Protocol):
    async def create(
        self,
        *,
        user_id: int,
        game: str,
        bet_amount: Money,
        seed_id: int,
        client_seed: str,
        nonce: int,
        params: dict[str, Any],
        result: dict[str, Any],
        payout: Money,
        multiplier: Decimal,
        status: str,
        server_seed_hash: str,
        idempotency_key: str,
    ) -> RoundRow: ...
    async def get_by_idempotency(self, idempotency_key: str) -> RoundRow | None: ...
    async def get_open(self, round_id: int, user_id: int) -> RoundRow | None:
        """Load an OPEN round locked ``FOR UPDATE`` (mines reveal/cashout races)."""
        ...

    async def update(
        self,
        round_id: int,
        *,
        result: dict[str, Any],
        payout: Money,
        multiplier: Decimal,
        status: str,
    ) -> RoundRow: ...
    async def history(
        self, user_id: int, game: str | None, cursor: int | None, limit: int
    ) -> list[HistoryEntry]: ...


@dataclass(frozen=True, slots=True)
class CrashRoundRow:
    id: int
    server_seed_hex: str
    seed_hash: str
    crash_point: Decimal
    status: str
    prev_hash: str | None
    started_at: datetime | None
    crashed_at: datetime | None


class CrashRepository(Protocol):
    async def create_round(
        self, server_seed_hex: str, seed_hash: str, crash_point: Decimal, prev_hash: str | None
    ) -> CrashRoundRow: ...
    async def set_crash_point(self, round_id: int, crash_point: Decimal) -> None: ...
    async def set_status(
        self, round_id: int, status: str, when: datetime | None = None
    ) -> None: ...
    async def recent_points(self, limit: int) -> list[Decimal]: ...
    async def place_bet(
        self, round_id: int, user_id: int, amount: Money, auto_cashout: Decimal | None
    ) -> int: ...
    async def cash_out(self, bet_id: int, multiplier: Decimal, payout: Money) -> None: ...
    async def mark_lost(self, round_id: int) -> list[int]: ...
    async def active_bets(self, round_id: int) -> list[dict[str, Any]]: ...
    async def last_round(self) -> CrashRoundRow | None: ...


@dataclass(frozen=True, slots=True)
class DepositRow:
    id: int
    user_id: int
    memo: str
    tx_hash: str | None
    amount: Money
    confirmations: int
    status: DepositStatus


class DepositRepository(Protocol):
    async def memo_for_user(self, user_id: int) -> str: ...
    async def upsert_detected(
        self, *, tx_hash: str, memo: str, amount: Money, confirmations: int
    ) -> tuple[DepositRow, bool]: ...
    async def set_confirmations(self, tx_hash: str, confirmations: int) -> None: ...
    async def mark_credited(self, deposit_id: int) -> None: ...
    async def pending(self) -> list[DepositRow]: ...
    async def find_user_by_memo(self, memo: str) -> int | None: ...
    async def list_for_user(self, user_id: int, limit: int) -> list[TxView]: ...


@dataclass(frozen=True, slots=True)
class WithdrawalRow:
    id: int
    user_id: int
    to_address: str
    amount: Money
    fee: Money
    status: WithdrawalStatus
    tx_hash: str | None
    idempotency_key: str


class WithdrawalRepository(Protocol):
    async def create(
        self,
        *,
        user_id: int,
        to_address: str,
        amount: Money,
        fee: Money,
        status: WithdrawalStatus,
        idempotency_key: str,
    ) -> tuple[WithdrawalRow, bool]: ...
    async def get(self, withdrawal_id: int) -> WithdrawalRow | None: ...
    async def set_status(
        self, withdrawal_id: int, status: WithdrawalStatus, tx_hash: str | None = None
    ) -> None: ...
    async def approved(self) -> list[WithdrawalRow]: ...
    async def in_review(self) -> list[WithdrawalRow]: ...
    async def in_flight(self) -> list[WithdrawalRow]: ...
    async def list_for_user(self, user_id: int, limit: int) -> list[TxView]: ...
    async def daily_total(self, since: datetime, currency: Currency) -> Money: ...


class OutboxRepository(Protocol):
    async def enqueue(self, event_type: str, payload: dict[str, Any]) -> None: ...
    async def pending(self, limit: int) -> list[dict[str, Any]]: ...
    async def mark_sent(self, event_id: int) -> None: ...
    async def mark_failed(self, event_id: int) -> None: ...


class RGRepository(Protocol):
    async def get_limits(self, user_id: int) -> RGLimits: ...
    async def set_limits(self, user_id: int, limits: RGLimits) -> None: ...
    async def self_exclude(self, user_id: int, until: datetime) -> None: ...


class AuditRepository(Protocol):
    async def record(
        self, actor: str, action: str, entity: str, entity_id: str, data: dict[str, Any]
    ) -> None: ...


class StatsRepository(Protocol):
    async def leaderboard(self, window: str, metric: str, limit: int) -> list[LeaderboardEntry]: ...
    async def house_pnl(self, currency: Currency) -> dict[str, Money]: ...


# --- unit of work -----------------------------------------------------------
@runtime_checkable
class UnitOfWork(Protocol):
    """One use case == one DB transaction. Repositories share the session."""

    users: UserRepository
    ledger: LedgerRepository
    fairness: FairnessRepository
    rounds: RoundRepository
    crash: CrashRepository
    deposits: DepositRepository
    withdrawals: WithdrawalRepository
    outbox: OutboxRepository
    rg: RGRepository
    audit: AuditRepository
    stats: StatsRepository

    async def __aenter__(self) -> UnitOfWork: ...
    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None: ...
    async def commit(self) -> None: ...
    async def rollback(self) -> None: ...


class UnitOfWorkFactory(Protocol):
    def __call__(self) -> UnitOfWork: ...

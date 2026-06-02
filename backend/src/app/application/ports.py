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
    WithdrawalAddressView,
)
from app.domain.aml import WithdrawalVelocity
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


class CursorStore(Protocol):
    """Durable integer cursor for incremental pollers (e.g. the deposit watcher's
    ``since_lt``). Survives process restarts so polling never re-scans from zero."""

    async def get_int(self, key: str) -> int | None: ...
    async def set_int(self, key: str, value: int) -> None: ...


class RateLimiter(Protocol):
    async def allow(self, key: str, limit: int, window_seconds: int) -> bool: ...
    async def allow_ip(self, scope: str, ip: str, limit: int, window_seconds: int) -> bool: ...


class SessionStore(Protocol):
    async def create(self, user_id: int, ttl: int) -> str: ...
    async def is_valid(self, user_id: int, session_id: str) -> bool: ...
    async def revoke(self, user_id: int, session_id: str) -> None: ...


@dataclass(frozen=True, slots=True)
class SessionActivity:
    """A user's *continuous* play session, projected from the activity store.

    ``minutes`` is whole minutes since the session started; ``minutes_since_reminder``
    is whole minutes since the last reality-check reminder was sent (or since the
    session started if none has been sent yet). Both are ``0`` when there is no live
    session.
    """

    user_id: int
    minutes: int
    minutes_since_reminder: int


class SessionActivityStore(Protocol):
    """Tracks responsible-gaming session time + reality-check reminders (Redis-backed).

    A session is a window of continuous activity: it starts on the first ``touch``
    and ends when the user is idle past an inactivity gap (a later ``touch`` then
    begins a fresh session). This is the source of truth for ``session_minutes_today``
    and for the reality-check worker; it is deliberately *not* the auth session.
    """

    async def touch(self, user_id: int, now: datetime) -> None:
        """Record activity now: start a session if none/idle, else extend it."""
        ...

    async def session_minutes(self, user_id: int, now: datetime) -> int:
        """Whole minutes of the user's current continuous session (``0`` if none)."""
        ...

    async def active_sessions(self, now: datetime) -> list[SessionActivity]:
        """All users with a live (non-idle) session, with reminder bookkeeping."""
        ...

    async def mark_reality_check(self, user_id: int, now: datetime) -> None:
        """Reset the reality-check reminder clock for the user to ``now``."""
        ...


class GameFlags(Protocol):
    """Fast operator kill-switch lookup consulted on the hot bet path.

    Fail-open: a backing-store error must read as *enabled* so a transient Redis
    blip never takes the whole product offline.
    """

    async def is_game_enabled(self, game: str) -> bool: ...


@dataclass(frozen=True, slots=True)
class OperatorConfig:
    """Operator-tunable runtime config: per-game kill switches + limit overrides.

    ``disabled_games`` is the set of games currently switched off. ``limits`` carries
    optional global overrides (``min_bet``/``max_bet``/``max_withdrawal``) as
    ``Decimal`` — absent keys fall back to the static :class:`Settings` defaults.
    """

    disabled_games: tuple[str, ...]
    limits: dict[str, Decimal]
    withdrawals_halted: bool


class OperatorConfigStore(Protocol):
    """Durable operator controls (Redis-backed): kill switches, limits, breaker."""

    async def get_config(self) -> OperatorConfig: ...
    async def set_game_enabled(self, game: str, enabled: bool) -> bool: ...
    async def is_game_enabled(self, game: str) -> bool: ...
    async def set_limit(self, name: str, value: Decimal | None) -> None: ...
    async def get_limits(self) -> dict[str, Decimal]: ...
    async def halt_withdrawals(self, reason: str) -> None:
        """Trip the withdrawals circuit-breaker (idempotent)."""
        ...

    async def clear_withdrawals_halt(self) -> None:
        """Clear the withdrawals circuit-breaker flag."""
        ...

    async def withdrawals_halted(self) -> bool: ...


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
    # Logical time of the on-chain transaction. The watcher persists the max ``lt``
    # seen as a cursor and passes it back as ``since_lt``. ``None`` for fakes.
    lt: int | None = None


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
@dataclass(frozen=True, slots=True)
class TwoFactorState:
    """A user's TOTP second-factor state. ``secret`` is plaintext (already opened)."""

    secret: str | None
    enabled: bool


class UserRepository(Protocol):
    async def get(self, user_id: int) -> User | None: ...
    async def get_by_telegram_id(self, telegram_id: int) -> User | None: ...
    async def create(
        self, telegram_id: int, username: str | None, referred_by: int | None
    ) -> User: ...
    async def set_status(self, user_id: int, status: UserStatus) -> None: ...
    async def set_age_ack(self, user_id: int, when: datetime) -> None: ...
    async def get_two_factor(self, user_id: int) -> TwoFactorState: ...
    async def set_two_factor_secret(self, user_id: int, secret: str) -> None:
        """Store a *pending* (not-yet-enabled) TOTP secret, sealed at rest."""
        ...

    async def set_two_factor_enabled(self, user_id: int, enabled: bool) -> None:
        """Flip the enabled flag. Disabling also clears the stored secret."""
        ...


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
    # When the transfer was first detected — used to age out stale pending rows
    # for reorg/orphan handling. ``None`` for fakes that do not track time.
    detected_at: datetime | None = None


class DepositRepository(Protocol):
    async def memo_for_user(self, user_id: int) -> str: ...
    async def upsert_detected(
        self, *, tx_hash: str, memo: str, amount: Money, confirmations: int
    ) -> tuple[DepositRow, bool]: ...
    async def set_confirmations(self, tx_hash: str, confirmations: int) -> None: ...
    async def mark_credited(self, deposit_id: int) -> None: ...
    async def mark_orphaned(self, deposit_id: int) -> None:
        """Mark a never-credited, no-longer-confirmable deposit as ORPHANED (reorg)."""
        ...

    async def mark_flagged(self, deposit_id: int) -> None:
        """Hold a confirmed deposit back from crediting (RG limit breach)."""
        ...

    async def pending(self) -> list[DepositRow]: ...
    async def stale_pending(self, older_than: datetime) -> list[DepositRow]:
        """Detected/confirmed (never credited) deposits first seen before ``older_than``."""
        ...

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
    # When the withdrawal was requested — used to time out stuck BROADCAST rows.
    # ``None`` for fakes that do not track time.
    created_at: datetime | None = None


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
    async def recent_velocity(
        self, user_id: int, since: datetime, currency: Currency
    ) -> WithdrawalVelocity:
        """Count + summed value of a user's non-refunded withdrawals since ``since``.

        Drives the AML velocity control. Excludes ``failed``/``refunded`` rows so a
        bounced attempt does not inflate a user's apparent velocity.
        """
        ...


class WithdrawalAddressRepository(Protocol):
    """Per-user allow-list of approved withdrawal destination addresses."""

    async def add_address(
        self, user_id: int, address: str, label: str | None
    ) -> WithdrawalAddressView:
        """Add (or return the existing) allow-listed address for the user."""
        ...

    async def list_addresses(self, user_id: int) -> list[WithdrawalAddressView]: ...
    async def remove_address(self, user_id: int, address_id: int) -> bool:
        """Delete an address by id; returns ``True`` iff a row was removed."""
        ...

    async def is_allowed(self, user_id: int, address: str) -> bool:
        """True if ``address`` is allow-listed (or the user has no allow-list)."""
        ...

    async def count(self, user_id: int) -> int: ...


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
    withdrawal_addresses: WithdrawalAddressRepository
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

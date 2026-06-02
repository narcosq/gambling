"""ORM models. Money columns are ``NUMERIC(38, 18)``; ledger entries are append-only."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.infrastructure.db.base import Base, MoneyNumeric


def _ts() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class UserModel(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    telegram_id: Mapped[int] = mapped_column(BigInteger, unique=True, index=True)
    username: Mapped[str | None] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(20), default="active", nullable=False)
    referred_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    age_ack_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # TOTP second factor: the base32 secret is stored sealed at rest (crypto.seal);
    # ``totp_enabled`` flips true only after the user confirms a code from the
    # provisioning URI. A pending (un-enabled) secret may exist before that.
    totp_secret_enc: Mapped[str | None] = mapped_column(Text)
    totp_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = _ts()


class AccountModel(Base):
    __tablename__ = "accounts"
    __table_args__ = (
        # NULLS NOT DISTINCT (PG15+): system accounts carry owner_id=NULL and must be
        # unique singletons — without this, Postgres treats NULLs as distinct and the
        # ON CONFLICT upsert would create duplicate house/bonus/escrow rows.
        UniqueConstraint(
            "owner_type",
            "owner_id",
            "currency",
            name="uq_account_owner_currency",
            postgresql_nulls_not_distinct=True,
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_type: Mapped[str] = mapped_column(String(20), nullable=False)
    owner_id: Mapped[int | None] = mapped_column(BigInteger)
    currency: Mapped[str] = mapped_column(String(8), nullable=False)
    created_at: Mapped[datetime] = _ts()


class LedgerTransactionModel(Base):
    __tablename__ = "ledger_transactions"

    id: Mapped[int] = mapped_column(primary_key=True)
    type: Mapped[str] = mapped_column(String(20), nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    reference: Mapped[str | None] = mapped_column(String(128))
    meta: Mapped[dict[str, Any]] = mapped_column("metadata", JSONB, default=dict)
    created_at: Mapped[datetime] = _ts()

    entries: Mapped[list[LedgerEntryModel]] = relationship(
        back_populates="transaction", cascade="all, delete-orphan"
    )


class LedgerEntryModel(Base):
    __tablename__ = "ledger_entries"
    __table_args__ = (Index("ix_entry_account", "account_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    transaction_id: Mapped[int] = mapped_column(
        ForeignKey("ledger_transactions.id"), nullable=False
    )
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"), nullable=False)
    amount: Mapped[MoneyNumeric]
    currency: Mapped[str] = mapped_column(String(8), nullable=False)
    created_at: Mapped[datetime] = _ts()

    transaction: Mapped[LedgerTransactionModel] = relationship(back_populates="entries")


class AccountBalanceModel(Base):
    """Cached O(1) balance projection, kept == SUM(entries) inside the same txn."""

    __tablename__ = "account_balances"

    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"), primary_key=True)
    currency: Mapped[str] = mapped_column(String(8), primary_key=True)
    amount: Mapped[MoneyNumeric]
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class FairnessSeedModel(Base):
    __tablename__ = "fairness_seeds"
    __table_args__ = (Index("ix_seed_user_active", "user_id", "active"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    # stored "encrypted" at rest in production; here the hex is kept directly and the
    # commitment hash is what is exposed before reveal.
    server_seed_enc: Mapped[str] = mapped_column(Text, nullable=False)
    server_seed_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    client_seed: Mapped[str] = mapped_column(String(64), nullable=False)
    nonce: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    revealed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _ts()


class GameRoundModel(Base):
    __tablename__ = "game_rounds"
    __table_args__ = (Index("ix_round_user_created", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    game: Mapped[str] = mapped_column(String(20), nullable=False)
    bet_amount: Mapped[MoneyNumeric]
    currency: Mapped[str] = mapped_column(String(8), default="USDT", nullable=False)
    seed_id: Mapped[int] = mapped_column(ForeignKey("fairness_seeds.id"), nullable=False)
    client_seed: Mapped[str] = mapped_column(String(64), nullable=False)
    nonce: Mapped[int] = mapped_column(Integer, nullable=False)
    params: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    result: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    payout: Mapped[MoneyNumeric]
    multiplier: Mapped[Decimal] = mapped_column(Numeric(20, 4), default=Decimal(0))
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    server_seed_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    created_at: Mapped[datetime] = _ts()
    settled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CrashRoundModel(Base):
    __tablename__ = "crash_rounds"

    id: Mapped[int] = mapped_column(primary_key=True)
    server_seed_enc: Mapped[str] = mapped_column(Text, nullable=False)
    seed_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    crash_point: Mapped[Decimal] = mapped_column(Numeric(20, 4), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="betting", nullable=False)
    prev_hash: Mapped[str | None] = mapped_column(String(64))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    crashed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _ts()


class CrashBetModel(Base):
    __tablename__ = "crash_bets"
    __table_args__ = (UniqueConstraint("round_id", "user_id", name="uq_crash_bet_round_user"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    round_id: Mapped[int] = mapped_column(ForeignKey("crash_rounds.id"), nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    bet_amount: Mapped[MoneyNumeric]
    auto_cashout: Mapped[Decimal | None] = mapped_column(Numeric(20, 4))
    cashed_out_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cashout_multiplier: Mapped[Decimal | None] = mapped_column(Numeric(20, 4))
    payout: Mapped[Decimal | None] = mapped_column(Numeric(38, 18))
    status: Mapped[str] = mapped_column(String(16), default="placed", nullable=False)
    created_at: Mapped[datetime] = _ts()


class DepositModel(Base):
    __tablename__ = "deposits"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    chain: Mapped[str] = mapped_column(String(16), default="ton")
    jetton: Mapped[str] = mapped_column(String(64), default="USDT")
    memo: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    tx_hash: Mapped[str | None] = mapped_column(String(128), unique=True)
    amount: Mapped[MoneyNumeric]
    confirmations: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(16), default="detected", nullable=False)
    detected_at: Mapped[datetime] = _ts()
    credited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class WithdrawalModel(Base):
    __tablename__ = "withdrawals"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    chain: Mapped[str] = mapped_column(String(16), default="ton")
    to_address: Mapped[str] = mapped_column(String(128), nullable=False)
    amount: Mapped[MoneyNumeric]
    fee: Mapped[MoneyNumeric]
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    tx_hash: Mapped[str | None] = mapped_column(String(128))
    idempotency_key: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    reviewed_by: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = _ts()
    finalized_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class WithdrawalAddressModel(Base):
    """Per-user allow-list of TON addresses approved as withdrawal destinations."""

    __tablename__ = "withdrawal_addresses"
    __table_args__ = (
        UniqueConstraint("user_id", "address", name="uq_withdrawal_address_user_addr"),
        Index("ix_withdrawal_address_user", "user_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    address: Mapped[str] = mapped_column(String(128), nullable=False)
    label: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = _ts()


class OutboxModel(Base):
    __tablename__ = "outbox"
    __table_args__ = (Index("ix_outbox_status", "status"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    event_type: Mapped[str] = mapped_column(String(48), nullable=False)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    status: Mapped[str] = mapped_column(String(16), default="pending", nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = _ts()
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class RGLimitModel(Base):
    __tablename__ = "rg_limits"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    deposit_daily: Mapped[Decimal | None] = mapped_column(Numeric(38, 18))
    loss_daily: Mapped[Decimal | None] = mapped_column(Numeric(38, 18))
    wager_daily: Mapped[Decimal | None] = mapped_column(Numeric(38, 18))
    session_minutes: Mapped[int | None] = mapped_column(Integer)
    self_excluded_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class AuditLogModel(Base):
    __tablename__ = "audit_log"
    __table_args__ = (Index("ix_audit_entity", "entity", "entity_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    actor: Mapped[str] = mapped_column(String(64), nullable=False)
    action: Mapped[str] = mapped_column(String(48), nullable=False)
    entity: Mapped[str] = mapped_column(String(32), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(64), nullable=False)
    data: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    created_at: Mapped[datetime] = _ts()

"""Lightweight domain entities & enums shared across the codebase."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from enum import Enum


class UserStatus(str, Enum):
    ACTIVE = "active"
    SELF_EXCLUDED = "self_excluded"
    BANNED = "banned"


class RoundStatus(str, Enum):
    OPEN = "open"
    SETTLED = "settled"
    REFUNDED = "refunded"


class CrashStatus(str, Enum):
    BETTING = "betting"
    RUNNING = "running"
    CRASHED = "crashed"
    SETTLED = "settled"


class CrashBetStatus(str, Enum):
    PLACED = "placed"
    CASHED_OUT = "cashed_out"
    LOST = "lost"
    REFUNDED = "refunded"


class DepositStatus(str, Enum):
    DETECTED = "detected"
    CONFIRMED = "confirmed"
    CREDITED = "credited"
    ORPHANED = "orphaned"
    # Confirmed on-chain but held back from crediting because a responsible-gaming
    # control (e.g. the daily deposit limit) would be breached. Funds are NOT lost:
    # custody stays intact and an operator can credit/refund out of band.
    FLAGGED = "flagged"


class WithdrawalStatus(str, Enum):
    REQUESTED = "requested"
    RESERVED = "reserved"
    REVIEW = "review"
    APPROVED = "approved"
    BROADCAST = "broadcast"
    CONFIRMED = "confirmed"
    FAILED = "failed"
    REFUNDED = "refunded"


class OutboxStatus(str, Enum):
    PENDING = "pending"
    SENT = "sent"
    FAILED = "failed"


@dataclass(frozen=True, slots=True)
class User:
    id: int
    telegram_id: int
    username: str | None
    status: UserStatus
    created_at: datetime
    referred_by: int | None = None
    age_ack_at: datetime | None = None

    @property
    def can_bet(self) -> bool:
        return self.status is UserStatus.ACTIVE

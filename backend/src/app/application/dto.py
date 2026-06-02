"""Application-layer DTOs — plain dataclasses passed across the use-case boundary.

Pydantic schemas live at the presentation edge; these are framework-free.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from typing import Any

from app.domain.entities import User
from app.domain.money import Currency, Money


@dataclass(frozen=True, slots=True)
class Balance:
    currency: Currency
    amount: Money


@dataclass(frozen=True, slots=True)
class AuthResult:
    user: User
    access_token: str
    refresh_token: str
    is_new: bool


@dataclass(frozen=True, slots=True)
class SeedView:
    server_seed_hash: str
    client_seed: str
    nonce: int
    revealed_server_seed: str | None = None


@dataclass(frozen=True, slots=True)
class MeView:
    user: User
    balances: list[Balance]
    active_seed_hash: str
    rg_limits: dict[str, Any]
    session_minutes_today: int
    two_factor_enabled: bool = False
    # Account-wide reality-check cadence (minutes) from operator config. This is a
    # global reminder interval (driven by the reality-check worker), NOT a per-user
    # RG limit — the UI shows it as informational, never writes it via /api/rg/limits.
    reality_check_minutes: int = 0


@dataclass(frozen=True, slots=True)
class FairnessRef:
    seed_hash: str
    client_seed: str
    nonce: int


@dataclass(frozen=True, slots=True)
class BetResult:
    round_id: int
    game: str
    result: dict[str, Any]
    bet_amount: Money
    payout: Money
    multiplier: Decimal
    won: bool
    balance: Money
    fairness: FairnessRef


@dataclass(frozen=True, slots=True)
class MinesState:
    round_id: int
    revealed: list[int]
    is_mine: dict[int, bool]
    picks: int
    current_multiplier: Decimal
    next_multiplier: Decimal
    bet_amount: Money
    status: str
    mine_positions: list[int] | None  # revealed only when the round ends
    payout: Money | None
    balance: Money


@dataclass(frozen=True, slots=True)
class VerifyResult:
    game: str
    multiplier: str
    won: bool
    result: dict[str, Any]


@dataclass(frozen=True, slots=True)
class DepositInfo:
    address: str
    memo: str
    min_deposit: Decimal
    confirmations_required: int
    jetton_master: str
    network: str
    # Withdrawal-side config surfaced alongside deposit info so the wallet UI
    # can render an authoritative fee / minimum readout before submitting.
    min_withdrawal: Decimal
    withdrawal_fee: Decimal


@dataclass(frozen=True, slots=True)
class TxView:
    id: int
    kind: str  # deposit | withdrawal
    amount: Money
    fee: Money | None
    status: str
    confirmations: int | None
    confirmations_required: int | None
    address: str | None
    tx_hash: str | None
    created_at: datetime


@dataclass(frozen=True, slots=True)
class WithdrawalResult:
    id: int
    status: str
    amount: Money
    fee: Money
    receive: Money
    balance: Money
    review: bool


@dataclass(frozen=True, slots=True)
class LeaderboardEntry:
    rank: int
    username: str
    wagered: Money
    profit: Money


@dataclass(frozen=True, slots=True)
class HistoryEntry:
    round_id: int
    game: str
    bet_amount: Money
    multiplier: Decimal
    payout: Money
    won: bool
    created_at: datetime
    nonce: int
    seed_hash: str


@dataclass(frozen=True, slots=True)
class CrashRoundView:
    round_id: int
    phase: str
    multiplier: Decimal
    server_seed_hash: str
    history: list[Decimal] = field(default_factory=list)


@dataclass(frozen=True, slots=True)
class TwoFactorEnrollment:
    """Result of starting TOTP enrollment: the shared secret + provisioning URI.

    The secret is shown once so the user can store it manually; the URI is rendered
    as a QR code by the client. Enrollment is pending until a code is confirmed.
    """

    secret: str
    otpauth_uri: str


@dataclass(frozen=True, slots=True)
class WithdrawalAddressView:
    id: int
    address: str
    label: str | None
    created_at: datetime

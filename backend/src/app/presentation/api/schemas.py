"""Pydantic v2 request schemas + DTO→JSON serializers.

Money is serialized as a decimal string at the edge (never a float). Amounts in
requests are strings/decimals and converted to ``Money`` in the use-case call.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.application.dto import (
    BetResult,
    DepositInfo,
    HistoryEntry,
    LeaderboardEntry,
    MeView,
    MinesState,
    SeedView,
    TwoFactorEnrollment,
    TxView,
    WithdrawalAddressView,
    WithdrawalResult,
)
from app.domain.entities import User
from app.domain.money import Money


# --- requests ---------------------------------------------------------------
class TelegramAuthRequest(BaseModel):
    init_data: str


class RefreshRequest(BaseModel):
    refresh_token: str


class DiceBet(BaseModel):
    amount: str
    target: int = Field(ge=2, le=98)
    direction: Literal["over", "under"]


class CoinflipBet(BaseModel):
    amount: str
    side: Literal["heads", "tails"]


class PlinkoBet(BaseModel):
    amount: str
    rows: int = 10
    risk: Literal["low", "med", "high"] = "med"


class RouletteBetItem(BaseModel):
    kind: str
    amount: str
    number: int | None = None


class RouletteBet(BaseModel):
    bets: list[RouletteBetItem] = Field(min_length=1)


class SlotsSpin(BaseModel):
    amount: str


class MinesStartReq(BaseModel):
    amount: str
    mines: int = Field(ge=1, le=24)


class MinesRevealReq(BaseModel):
    tile: int = Field(ge=0, le=24)


class ClientSeedReq(BaseModel):
    client_seed: str


class VerifyReq(BaseModel):
    server_seed: str
    client_seed: str
    nonce: int
    game: str
    params: dict[str, Any] = Field(default_factory=dict)


class WithdrawReq(BaseModel):
    to_address: str
    amount: str
    # Required only when the user has 2FA enabled; otherwise ignored.
    two_factor_code: str | None = None


class TwoFactorCodeReq(BaseModel):
    code: str = Field(min_length=6, max_length=10)


class WithdrawalAddressReq(BaseModel):
    address: str
    label: str | None = Field(default=None, max_length=64)


class RGLimitsReq(BaseModel):
    deposit_daily: str | None = None
    loss_daily: str | None = None
    wager_daily: str | None = None
    session_minutes: int | None = None


class SelfExcludeReq(BaseModel):
    days: int = Field(ge=1, le=3650)


class TonConnectVerifyReq(BaseModel):
    address: str
    proof: str


# --- serializers ------------------------------------------------------------
def money_str(m: Money) -> str:
    return str(m.amount)


def user_json(u: User) -> dict[str, Any]:
    return {
        "id": u.id,
        "telegram_id": u.telegram_id,
        "username": u.username,
        "status": u.status.value,
        "created_at": u.created_at.isoformat(),
        "age_acknowledged": u.age_ack_at is not None,
    }


def me_json(me: MeView) -> dict[str, Any]:
    return {
        "user": user_json(me.user),
        "balances": [
            {"currency": b.currency.value, "amount": money_str(b.amount)} for b in me.balances
        ],
        "active_seed_hash": me.active_seed_hash,
        "rg_limits": me.rg_limits,
        "session_minutes_today": me.session_minutes_today,
        "two_factor_enabled": me.two_factor_enabled,
        # Account-wide reality-check cadence (informational; reminders are global,
        # not a per-user RG limit). 0 means reminders are effectively off.
        "reality_check_minutes": me.reality_check_minutes,
    }


def bet_json(r: BetResult) -> dict[str, Any]:
    return {
        "round_id": r.round_id,
        "game": r.game,
        "result": r.result,
        "bet_amount": money_str(r.bet_amount),
        "payout": money_str(r.payout),
        "multiplier": str(r.multiplier),
        "won": r.won,
        "balance": money_str(r.balance),
        "fairness": {
            "seed_hash": r.fairness.seed_hash,
            "client_seed": r.fairness.client_seed,
            "nonce": r.fairness.nonce,
        },
    }


def mines_json(s: MinesState) -> dict[str, Any]:
    return {
        "round_id": s.round_id,
        "revealed": s.revealed,
        "is_mine": {str(k): v for k, v in s.is_mine.items()},
        "picks": s.picks,
        "current_multiplier": str(s.current_multiplier),
        "next_multiplier": str(s.next_multiplier),
        "bet_amount": money_str(s.bet_amount),
        "status": s.status,
        "mine_positions": s.mine_positions,
        "payout": money_str(s.payout) if s.payout is not None else None,
        "balance": money_str(s.balance),
    }


def seed_json(s: SeedView) -> dict[str, Any]:
    return {
        "server_seed_hash": s.server_seed_hash,
        "client_seed": s.client_seed,
        "nonce": s.nonce,
        "revealed_server_seed": s.revealed_server_seed,
    }


def deposit_info_json(d: DepositInfo) -> dict[str, Any]:
    return {
        "address": d.address,
        "memo": d.memo,
        "min_deposit": str(d.min_deposit),
        "confirmations_required": d.confirmations_required,
        "jetton_master": d.jetton_master,
        "network": d.network,
        "min_withdrawal": str(d.min_withdrawal),
        "withdrawal_fee": str(d.withdrawal_fee),
    }


def tx_json(t: TxView) -> dict[str, Any]:
    return {
        "id": t.id,
        "kind": t.kind,
        "amount": money_str(t.amount),
        "fee": money_str(t.fee) if t.fee is not None else None,
        "status": t.status,
        "confirmations": t.confirmations,
        "confirmations_required": t.confirmations_required,
        "address": t.address,
        "tx_hash": t.tx_hash,
        "created_at": t.created_at.isoformat(),
    }


def withdrawal_json(w: WithdrawalResult) -> dict[str, Any]:
    return {
        "id": w.id,
        "status": w.status,
        "amount": money_str(w.amount),
        "fee": money_str(w.fee),
        "receive": money_str(w.receive),
        "balance": money_str(w.balance),
        "review": w.review,
    }


def two_factor_enrollment_json(e: TwoFactorEnrollment) -> dict[str, Any]:
    return {"secret": e.secret, "otpauth_uri": e.otpauth_uri}


def withdrawal_address_json(a: WithdrawalAddressView) -> dict[str, Any]:
    return {
        "id": a.id,
        "address": a.address,
        "label": a.label,
        "created_at": a.created_at.isoformat(),
    }


def leaderboard_json(e: LeaderboardEntry) -> dict[str, Any]:
    return {
        "rank": e.rank,
        "username": e.username,
        "wagered": money_str(e.wagered),
        "profit": money_str(e.profit),
    }


def history_json(h: HistoryEntry) -> dict[str, Any]:
    return {
        "round_id": h.round_id,
        "game": h.game,
        "bet_amount": money_str(h.bet_amount),
        "multiplier": str(h.multiplier),
        "payout": money_str(h.payout),
        "won": h.won,
        "created_at": h.created_at.isoformat(),
        "nonce": h.nonce,
        "seed_hash": h.seed_hash,
    }

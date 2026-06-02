"""Instant-game routers (dice, coinflip, plinko, roulette, slots) + stateful mines."""

from __future__ import annotations

from decimal import Decimal
from uuid import uuid4

from fastapi import APIRouter, Depends

from app.application.dto import BetResult
from app.domain.money import Currency, Money
from app.infrastructure import metrics
from app.presentation.api.deps import ContainerDep, IdempotencyKey, UserId, rate_limit_bet
from app.presentation.api.schemas import (
    CoinflipBet,
    DiceBet,
    MinesRevealReq,
    MinesStartReq,
    PlinkoBet,
    RouletteBet,
    SlotsSpin,
    bet_json,
    mines_json,
)

router = APIRouter(prefix="/api/games", tags=["games"], dependencies=[Depends(rate_limit_bet)])
USDT = Currency.USDT


def _key(idem: str | None) -> str:
    return idem or uuid4().hex


def _observe(result: BetResult) -> dict[str, object]:
    """Record bet/payout metrics, then serialize. Bounded label: game name only."""
    metrics.observe_bet(result.game)
    metrics.observe_payout(result.payout)
    return bet_json(result)


@router.post("/dice/bet")
async def dice_bet(
    req: DiceBet, user_id: UserId, container: ContainerDep, idem: IdempotencyKey
) -> dict[str, object]:
    result = await container.games.play(
        user_id=user_id,
        game="dice",
        amount=Money.of(req.amount, USDT),
        params={"target": req.target, "direction": req.direction},
        idempotency_key=_key(idem),
    )
    return _observe(result)


@router.post("/coinflip/bet")
async def coinflip_bet(
    req: CoinflipBet, user_id: UserId, container: ContainerDep, idem: IdempotencyKey
) -> dict[str, object]:
    result = await container.games.play(
        user_id=user_id,
        game="coinflip",
        amount=Money.of(req.amount, USDT),
        params={"side": req.side},
        idempotency_key=_key(idem),
    )
    return _observe(result)


@router.post("/plinko/bet")
async def plinko_bet(
    req: PlinkoBet, user_id: UserId, container: ContainerDep, idem: IdempotencyKey
) -> dict[str, object]:
    result = await container.games.play(
        user_id=user_id,
        game="plinko",
        amount=Money.of(req.amount, USDT),
        params={"rows": req.rows, "risk": req.risk},
        idempotency_key=_key(idem),
    )
    return _observe(result)


@router.post("/roulette/bet")
async def roulette_bet(
    req: RouletteBet, user_id: UserId, container: ContainerDep, idem: IdempotencyKey
) -> dict[str, object]:
    total = sum((Decimal(b.amount) for b in req.bets), Decimal(0))
    params: dict[str, object] = {"bets": [b.model_dump(exclude_none=True) for b in req.bets]}
    result = await container.games.play(
        user_id=user_id,
        game="roulette",
        amount=Money.of(total, USDT),
        params=params,
        idempotency_key=_key(idem),
    )
    return _observe(result)


@router.post("/slots/spin")
async def slots_spin(
    req: SlotsSpin, user_id: UserId, container: ContainerDep, idem: IdempotencyKey
) -> dict[str, object]:
    result = await container.games.play(
        user_id=user_id,
        game="slots",
        amount=Money.of(req.amount, USDT),
        params={},
        idempotency_key=_key(idem),
    )
    return _observe(result)


# --- mines (stateful) -------------------------------------------------------
@router.post("/mines/bet")
async def mines_bet(
    req: MinesStartReq, user_id: UserId, container: ContainerDep, idem: IdempotencyKey
) -> dict[str, object]:
    state = await container.games.mines_start(
        user_id=user_id,
        amount=Money.of(req.amount, USDT),
        mines=req.mines,
        idempotency_key=_key(idem),
    )
    return mines_json(state)


@router.post("/mines/{round_id}/reveal")
async def mines_reveal(
    round_id: int, req: MinesRevealReq, user_id: UserId, container: ContainerDep
) -> dict[str, object]:
    state = await container.games.mines_reveal(user_id=user_id, round_id=round_id, tile=req.tile)
    return mines_json(state)


@router.post("/mines/{round_id}/cashout")
async def mines_cashout(
    round_id: int, user_id: UserId, container: ContainerDep
) -> dict[str, object]:
    state = await container.games.mines_cashout(user_id=user_id, round_id=round_id)
    return mines_json(state)

"""Wallet routers: deposit info, withdraw, transactions, TON Connect."""

from __future__ import annotations

from uuid import uuid4

from fastapi import APIRouter

from app.domain.money import Currency, Money
from app.presentation.api.deps import ContainerDep, IdempotencyKey, UserId
from app.presentation.api.schemas import (
    TonConnectVerifyReq,
    WithdrawReq,
    deposit_info_json,
    tx_json,
    withdrawal_json,
)

router = APIRouter(prefix="/api/wallet", tags=["wallet"])
USDT = Currency.USDT


@router.get("/deposit-info")
async def deposit_info(user_id: UserId, container: ContainerDep) -> dict[str, object]:
    return deposit_info_json(await container.wallet.deposit_info(user_id))


@router.post("/withdraw")
async def withdraw(
    req: WithdrawReq, user_id: UserId, container: ContainerDep, idem: IdempotencyKey
) -> dict[str, object]:
    result = await container.wallet.request_withdrawal(
        user_id=user_id,
        to_address=req.to_address,
        amount=Money.of(req.amount, USDT),
        idempotency_key=idem or uuid4().hex,
    )
    return withdrawal_json(result)


@router.get("/transactions")
async def transactions(user_id: UserId, container: ContainerDep) -> dict[str, object]:
    txs = await container.wallet.transactions(user_id)
    return {"transactions": [tx_json(t) for t in txs]}


@router.post("/tonconnect/challenge")
async def tonconnect_challenge(user_id: UserId, container: ContainerDep) -> dict[str, str]:
    return await container.wallet.tonconnect_challenge(user_id)


@router.post("/tonconnect/verify")
async def tonconnect_verify(
    req: TonConnectVerifyReq, user_id: UserId, container: ContainerDep
) -> dict[str, str]:
    return await container.wallet.tonconnect_verify(user_id, req.address, req.proof)

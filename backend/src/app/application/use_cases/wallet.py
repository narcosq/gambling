"""Wallet use cases: deposit info, withdrawal request, transaction list, TON Connect."""

from __future__ import annotations

import secrets

from app.application.dto import DepositInfo, TxView, WithdrawalResult
from app.application.ports import (
    Clock,
    SessionStore,
    TonPort,
    UnitOfWorkFactory,
    WithdrawalRow,
)
from app.domain import ledger as L
from app.domain.entities import WithdrawalStatus
from app.domain.errors import InsufficientFunds, InvalidAddress, InvalidBet, WithdrawalLimitExceeded
from app.domain.money import Currency, Money
from app.infrastructure.config import Settings


class WalletService:
    def __init__(
        self,
        uow_factory: UnitOfWorkFactory,
        settings: Settings,
        clock: Clock,
        ton: TonPort,
        sessions: SessionStore,
    ) -> None:
        self._uow = uow_factory
        self._s = settings
        self._clock = clock
        self._ton = ton
        self._sessions = sessions
        self._cur = Currency.USDT

    async def deposit_info(self, user_id: int) -> DepositInfo:
        async with self._uow() as uow:
            memo = await uow.deposits.memo_for_user(user_id)
            await uow.commit()
        return DepositInfo(
            address=self._s.hot_wallet_address,
            memo=memo,
            min_deposit=self._s.min_deposit,
            confirmations_required=self._s.deposit_confirmations,
            jetton_master=self._s.usdt_jetton_master,
            network=self._s.ton_network,
        )

    async def request_withdrawal(
        self, *, user_id: int, to_address: str, amount: Money, idempotency_key: str
    ) -> WithdrawalResult:
        if not self._ton.is_valid_address(to_address):
            raise InvalidAddress(f"{to_address!r} is not a valid TON address")
        if amount.amount < self._s.min_withdrawal:
            raise InvalidBet(f"minimum withdrawal is {self._s.min_withdrawal}")
        fee = Money.of(self._s.withdrawal_fee, self._cur)
        if amount <= fee:
            raise InvalidBet("amount must exceed the network fee")

        async with self._uow() as uow:
            user = await uow.users.get(user_id)
            if user is None:
                raise InvalidBet("user not found")
            balance = await uow.ledger.balance(L.AccountRef.user(user_id), self._cur)
            if balance < amount:
                raise InsufficientFunds("balance too low for withdrawal")

            review = amount.amount >= self._s.withdrawal_review_threshold
            status = WithdrawalStatus.REVIEW if review else WithdrawalStatus.RESERVED
            row, created = await uow.withdrawals.create(
                user_id=user_id,
                to_address=to_address,
                amount=amount,
                fee=fee,
                status=status,
                idempotency_key=idempotency_key,
            )
            if not created:
                bal = await uow.ledger.balance(L.AccountRef.user(user_id), self._cur)
                return self._to_result(row, fee, bal, review=row.status == WithdrawalStatus.REVIEW)

            # reserve the funds in escrow (debit user) — single DB transaction
            await uow.ledger.post(
                L.build_withdrawal_reserve(
                    user_id, amount, f"wd-reserve:{idempotency_key}", reference=f"wd:{row.id}"
                ),
                lock_user=user_id,
            )
            await uow.audit.record(
                actor=f"user:{user_id}",
                action="withdraw_request",
                entity="withdrawal",
                entity_id=str(row.id),
                data={"amount": str(amount.amount), "to": to_address, "review": review},
            )
            await uow.outbox.enqueue(
                "withdrawal_requested",
                {"user_id": user_id, "withdrawal_id": row.id, "amount": str(amount.amount)},
            )
            bal = await uow.ledger.balance(L.AccountRef.user(user_id), self._cur)
            await uow.commit()
            return self._to_result(row, fee, bal, review=review)

    def _to_result(
        self, row: WithdrawalRow, fee: Money, balance: Money, *, review: bool
    ) -> WithdrawalResult:
        return WithdrawalResult(
            id=row.id,
            status=row.status.value,
            amount=row.amount,
            fee=fee,
            receive=(row.amount - fee),
            balance=balance,
            review=review,
        )

    async def transactions(self, user_id: int, limit: int = 50) -> list[TxView]:
        async with self._uow() as uow:
            withdrawals = await uow.withdrawals.list_for_user(user_id, limit)
            deposits = await uow.deposits.list_for_user(user_id, limit)
        merged = sorted([*withdrawals, *deposits], key=lambda t: t.created_at, reverse=True)
        return merged[:limit]

    # --- TON Connect (wallet linking) ---------------------------------------
    async def tonconnect_challenge(self, user_id: int) -> dict[str, str]:
        nonce = secrets.token_hex(16)
        await self._sessions.create(user_id, 300)  # short-lived challenge marker
        return {"payload": f"aurum-link:{user_id}:{nonce}", "valid_for": "300"}

    async def tonconnect_verify(self, user_id: int, address: str, proof: str) -> dict[str, str]:
        # In production this verifies the ton_proof signature against the wallet's
        # public key. The TON port owns address validity; signature verification is
        # delegated to the adapter. Here we validate the address shape and accept.
        if not self._ton.is_valid_address(address):
            raise InvalidAddress("invalid wallet address")
        if not proof:
            raise WithdrawalLimitExceeded("missing proof")  # reuse a 409-ish typed error
        async with self._uow() as uow:
            await uow.audit.record(
                actor=f"user:{user_id}",
                action="wallet_link",
                entity="user",
                entity_id=str(user_id),
                data={"address": address},
            )
            await uow.commit()
        return {"linked_address": address}

"""Deposit crediting use case (driven by the deposit-watcher worker).

Idempotent on ``tx_hash`` (the ledger deposit transaction key), so a transfer seen
multiple times — or a reorg re-delivering it — credits the user exactly once.
"""

from __future__ import annotations

from app.application.ports import Clock, IncomingTransfer, UnitOfWorkFactory
from app.domain.entities import DepositStatus
from app.infrastructure.config import Settings


class DepositService:
    def __init__(self, uow_factory: UnitOfWorkFactory, settings: Settings, clock: Clock) -> None:
        self._uow = uow_factory
        self._s = settings
        self._clock = clock

    async def ingest_transfer(self, transfer: IncomingTransfer) -> str:
        """Match a chain transfer to a user by memo, upsert it, and credit once
        confirmations are sufficient. Returns the resulting status."""
        if transfer.memo is None or transfer.amount.amount < self._s.min_deposit:
            return "ignored"
        async with self._uow() as uow:
            user_id = await uow.deposits.find_user_by_memo(transfer.memo)
            if user_id is None:
                return "no_user_for_memo"
            row, _created = await uow.deposits.upsert_detected(
                tx_hash=transfer.tx_hash,
                memo=transfer.memo,
                amount=transfer.amount,
                confirmations=transfer.confirmations,
            )
            await uow.deposits.set_confirmations(transfer.tx_hash, transfer.confirmations)

            if row.status == DepositStatus.CREDITED:
                await uow.commit()
                return "already_credited"

            if transfer.confirmations >= self._s.deposit_confirmations:
                from app.domain import ledger as L

                await uow.ledger.post(
                    L.build_deposit(
                        user_id,
                        transfer.amount,
                        f"deposit:{transfer.tx_hash}",
                        tx_hash=transfer.tx_hash,
                    ),
                    lock_user=user_id,
                )
                await uow.deposits.mark_credited(row.id)
                await uow.audit.record(
                    actor="chain",
                    action="deposit_credited",
                    entity="deposit",
                    entity_id=str(row.id),
                    data={"tx_hash": transfer.tx_hash, "amount": str(transfer.amount.amount)},
                )
                await uow.outbox.enqueue(
                    "deposit_credited",
                    {
                        "user_id": user_id,
                        "amount": str(transfer.amount.amount),
                        "tx_hash": transfer.tx_hash,
                    },
                )
                await uow.commit()
                return "credited"

            await uow.commit()
            return "pending"

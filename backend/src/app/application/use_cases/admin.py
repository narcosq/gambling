"""Lightweight operator/admin use cases: review queue, approve/reject, house P&L."""

from __future__ import annotations

from app.application.dto import TxView, WithdrawalResult
from app.application.ports import Clock, UnitOfWorkFactory
from app.domain import ledger as L
from app.domain.entities import WithdrawalStatus
from app.domain.errors import GameRoundError
from app.domain.money import Currency


class AdminService:
    def __init__(self, uow_factory: UnitOfWorkFactory, clock: Clock) -> None:
        self._uow = uow_factory
        self._clock = clock
        self._cur = Currency.USDT

    async def review_queue(self) -> list[TxView]:
        async with self._uow() as uow:
            rows = await uow.withdrawals.in_review()
        return [
            TxView(
                id=r.id,
                kind="withdrawal",
                amount=r.amount,
                fee=r.fee,
                status=r.status.value,
                confirmations=None,
                confirmations_required=None,
                address=r.to_address,
                tx_hash=r.tx_hash,
                created_at=self._clock.now(),
            )
            for r in rows
        ]

    async def approve_withdrawal(self, *, admin: str, withdrawal_id: int) -> str:
        async with self._uow() as uow:
            row = await uow.withdrawals.get(withdrawal_id)
            if row is None or row.status != WithdrawalStatus.REVIEW:
                raise GameRoundError("withdrawal is not awaiting review")
            await uow.withdrawals.set_status(withdrawal_id, WithdrawalStatus.APPROVED)
            await uow.audit.record(
                actor=admin,
                action="withdrawal_approved",
                entity="withdrawal",
                entity_id=str(withdrawal_id),
                data={},
            )
            await uow.commit()
        return "approved"

    async def reject_withdrawal(self, *, admin: str, withdrawal_id: int) -> str:
        """Reject and refund the reserved funds back to the user."""
        async with self._uow() as uow:
            row = await uow.withdrawals.get(withdrawal_id)
            if row is None or row.status not in (
                WithdrawalStatus.REVIEW,
                WithdrawalStatus.RESERVED,
                WithdrawalStatus.APPROVED,
            ):
                raise GameRoundError("withdrawal cannot be rejected in its current state")
            await uow.ledger.post(
                L.build_withdrawal_refund(
                    row.user_id,
                    row.amount,
                    f"wd-reject-refund:{withdrawal_id}",
                    reference=f"wd:{withdrawal_id}",
                ),
                lock_user=row.user_id,
            )
            await uow.withdrawals.set_status(withdrawal_id, WithdrawalStatus.REFUNDED)
            await uow.audit.record(
                actor=admin,
                action="withdrawal_rejected",
                entity="withdrawal",
                entity_id=str(withdrawal_id),
                data={"refunded": str(row.amount.amount)},
            )
            await uow.outbox.enqueue(
                "withdrawal_rejected", {"user_id": row.user_id, "withdrawal_id": withdrawal_id}
            )
            await uow.commit()
        return "rejected_and_refunded"

    async def house_pnl(self) -> dict[str, str]:
        async with self._uow() as uow:
            pnl = await uow.stats.house_pnl(self._cur)
            recon = await uow.ledger.reconcile(self._cur)
        out = {k: str(v.amount) for k, v in pnl.items()}
        out.update({f"recon_{k}": str(v.amount) for k, v in recon.items()})
        return out

    # WithdrawalResult re-exported for routers that surface approve results
    _ = WithdrawalResult

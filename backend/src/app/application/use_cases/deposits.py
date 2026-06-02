"""Deposit crediting use case (driven by the deposit-watcher worker).

Idempotent on ``tx_hash`` (the ledger deposit transaction key), so a transfer seen
multiple times — or a reorg re-delivering it — credits the user exactly once.

Lifecycle the watcher drives through this service:

* :meth:`ingest_transfer` — match a chain transfer to a user, upsert it, and credit
  once confirmations are sufficient *and* the responsible-gaming deposit limit
  allows it. An over-limit credit is **held** (status FLAGGED), never silently
  credited and never lost — custody stays intact for out-of-band resolution.
* :meth:`poll_confirmations` — re-reads on-chain confirmations for still-pending
  deposits and credits them once they cross the threshold (incremental, so the
  watcher does not have to re-ingest the whole window every tick).
* :meth:`sweep_orphans` — ages out detected-but-never-credited deposits that the
  chain can no longer confirm (reorg/orphan) into status ORPHANED.
"""

from __future__ import annotations

from datetime import timedelta

from app.application.ports import (
    Clock,
    DepositRow,
    IncomingTransfer,
    TonPort,
    UnitOfWork,
    UnitOfWorkFactory,
)
from app.domain import ledger as L
from app.domain.entities import DepositStatus
from app.domain.errors import LimitReached, SelfExcluded
from app.domain.money import Currency
from app.domain.responsible_gaming import check_deposit
from app.infrastructure.config import Settings


class DepositService:
    def __init__(
        self,
        uow_factory: UnitOfWorkFactory,
        settings: Settings,
        clock: Clock,
        ton: TonPort | None = None,
    ) -> None:
        self._uow = uow_factory
        self._s = settings
        self._clock = clock
        self._ton = ton
        self._cur = Currency.USDT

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
            if row.status in (DepositStatus.ORPHANED, DepositStatus.FLAGGED):
                # Terminal/held — do not auto-credit; an operator owns resolution.
                await uow.commit()
                return str(row.status.value)

            if transfer.confirmations >= self._s.deposit_confirmations:
                outcome = await self._credit(uow, row, user_id)
                await uow.commit()
                return outcome

            await uow.commit()
            return "pending"

    async def poll_confirmations(self) -> int:
        """Re-read confirmations for still-pending deposits and credit the ready ones.

        Returns the number of deposits newly credited. Uses the TON port's
        per-tx ``confirmations`` so progress is tracked without re-ingesting the
        whole transfer window. No-op when no TON port is wired.
        """
        if self._ton is None:
            return 0
        async with self._uow() as uow:
            pending = await uow.deposits.pending()
        credited = 0
        for row in pending:
            if row.tx_hash is None:
                continue
            confs = await self._ton.confirmations(row.tx_hash)
            async with self._uow() as uow:
                fresh = await self._reload(uow, row.tx_hash)
                if fresh is None or fresh.status in (
                    DepositStatus.CREDITED,
                    DepositStatus.ORPHANED,
                    DepositStatus.FLAGGED,
                ):
                    await uow.commit()
                    continue
                await uow.deposits.set_confirmations(row.tx_hash, confs)
                if confs >= self._s.deposit_confirmations:
                    outcome = await self._credit(uow, fresh, fresh.user_id)
                    if outcome == "credited":
                        credited += 1
                await uow.commit()
        return credited

    async def sweep_orphans(self) -> int:
        """Mark detected-but-never-credited deposits the chain can no longer confirm
        as ORPHANED once they age past the configured grace window. No funds move
        (an orphan was never credited). Returns the number marked."""
        grace = self._clock.now() - timedelta(seconds=self._s.deposit_orphan_grace_seconds)
        async with self._uow() as uow:
            stale = await uow.deposits.stale_pending(grace)
            marked = 0
            for row in stale:
                # If the chain still confirms it, it is not an orphan — re-confirm
                # opportunistically so a slow-but-real deposit is not discarded.
                if self._ton is not None and row.tx_hash is not None:
                    confs = await self._ton.confirmations(row.tx_hash)
                    if confs >= self._s.deposit_confirmations:
                        await uow.deposits.set_confirmations(row.tx_hash, confs)
                        outcome = await self._credit(uow, row, row.user_id)
                        if outcome != "credited":
                            await uow.deposits.mark_flagged(row.id)
                        continue
                await uow.deposits.mark_orphaned(row.id)
                await uow.audit.record(
                    actor="chain",
                    action="deposit_orphaned",
                    entity="deposit",
                    entity_id=str(row.id),
                    data={"tx_hash": row.tx_hash, "amount": str(row.amount.amount)},
                )
                marked += 1
            await uow.commit()
        return marked

    # --- internals ----------------------------------------------------------
    async def _credit(self, uow: UnitOfWork, row: DepositRow, user_id: int) -> str:
        """Credit a confirmed deposit, enforcing the RG daily-deposit limit first.

        On a limit breach the deposit is **held** (FLAGGED), never credited and
        never lost. The ledger post is idempotent on ``deposit:{tx_hash}``.
        """
        tx_hash = row.tx_hash
        if tx_hash is None:  # pragma: no cover - upsert always sets tx_hash
            return "pending"
        limits = await uow.rg.get_limits(user_id)
        since = self._clock.now() - timedelta(seconds=86400)
        totals = await uow.ledger.daily_totals(user_id, since, self._cur)
        try:
            check_deposit(limits, totals, row.amount, self._clock.now())
        except (LimitReached, SelfExcluded) as exc:
            await uow.deposits.mark_flagged(row.id)
            await uow.audit.record(
                actor="chain",
                action="deposit_flagged",
                entity="deposit",
                entity_id=str(row.id),
                data={
                    "tx_hash": tx_hash,
                    "amount": str(row.amount.amount),
                    "reason": exc.code,
                },
            )
            return "flagged"

        await uow.ledger.post(
            L.build_deposit(user_id, row.amount, f"deposit:{tx_hash}", tx_hash=tx_hash),
            lock_user=user_id,
        )
        await uow.deposits.mark_credited(row.id)
        await uow.audit.record(
            actor="chain",
            action="deposit_credited",
            entity="deposit",
            entity_id=str(row.id),
            data={"tx_hash": tx_hash, "amount": str(row.amount.amount)},
        )
        await uow.outbox.enqueue(
            "deposit_credited",
            {"user_id": user_id, "amount": str(row.amount.amount), "tx_hash": tx_hash},
        )
        return "credited"

    @staticmethod
    async def _reload(uow: UnitOfWork, tx_hash: str) -> DepositRow | None:
        for row in await uow.deposits.pending():
            if row.tx_hash == tx_hash:
                return row
        return None

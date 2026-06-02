"""Lightweight operator/admin use cases: review queue, approve/reject, house P&L,
operator runtime controls (game kill switches, limit overrides, circuit-breaker)."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation

from app.application.dto import TxView, WithdrawalResult
from app.application.ports import Clock, OperatorConfig, OperatorConfigStore, UnitOfWorkFactory
from app.domain import ledger as L
from app.domain.entities import WithdrawalStatus
from app.domain.errors import GameRoundError
from app.domain.games import KNOWN_GAMES
from app.domain.money import Currency


class AdminService:
    def __init__(
        self,
        uow_factory: UnitOfWorkFactory,
        clock: Clock,
        *,
        operator_config: OperatorConfigStore | None = None,
    ) -> None:
        self._uow = uow_factory
        self._clock = clock
        self._config = operator_config
        self._cur = Currency.USDT

    # --- operator runtime controls -----------------------------------------
    def _require_config(self) -> OperatorConfigStore:
        if self._config is None:  # pragma: no cover - always wired in the container
            raise GameRoundError("operator config store not configured")
        return self._config

    async def get_config(self) -> dict[str, object]:
        cfg: OperatorConfig = await self._require_config().get_config()
        return {
            "games": {g: g not in cfg.disabled_games for g in sorted(KNOWN_GAMES)},
            "disabled_games": list(cfg.disabled_games),
            "limits": {k: str(v) for k, v in cfg.limits.items()},
            "withdrawals_halted": cfg.withdrawals_halted,
        }

    async def toggle_game(self, *, admin: str, game: str, enabled: bool) -> bool:
        if game not in KNOWN_GAMES:
            raise GameRoundError(f"unknown game: {game}")
        config = self._require_config()
        result = await config.set_game_enabled(game, enabled)
        async with self._uow() as uow:
            await uow.audit.record(
                actor=admin,
                action="game_toggled",
                entity="game",
                entity_id=game,
                data={"enabled": enabled},
            )
            await uow.commit()
        return result

    async def set_limits(self, *, admin: str, limits: dict[str, str | None]) -> dict[str, str]:
        """Apply (or clear, on ``None``) global limit overrides. Decimal, never float."""
        config = self._require_config()
        for name, raw in limits.items():
            if raw is None:
                await config.set_limit(name, None)
                continue
            try:
                value = Decimal(raw)
            except (InvalidOperation, ValueError) as exc:
                raise GameRoundError(f"invalid limit value for {name}: {raw}") from exc
            if value < 0:
                raise GameRoundError(f"limit {name} must be non-negative")
            await config.set_limit(name, value)
        async with self._uow() as uow:
            await uow.audit.record(
                actor=admin,
                action="limits_updated",
                entity="operator_config",
                entity_id="limits",
                data={k: (v if v is None else str(v)) for k, v in limits.items()},
            )
            await uow.commit()
        return {k: str(v) for k, v in (await config.get_limits()).items()}

    async def clear_withdrawals_halt(self, *, admin: str) -> bool:
        config = self._require_config()
        await config.clear_withdrawals_halt()
        async with self._uow() as uow:
            await uow.audit.record(
                actor=admin,
                action="withdrawals_halt_cleared",
                entity="operator_config",
                entity_id="withdrawals_halted",
                data={},
            )
            await uow.commit()
        return False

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

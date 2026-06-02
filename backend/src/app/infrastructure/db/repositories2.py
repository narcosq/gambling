"""SQLAlchemy implementations: crash, deposits, withdrawals, outbox, RG, audit, stats."""

from __future__ import annotations

from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import and_, func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.dto import LeaderboardEntry, TxView, WithdrawalAddressView
from app.application.ports import CrashRoundRow, DepositRow, WithdrawalRow
from app.domain.aml import WithdrawalVelocity
from app.domain.entities import DepositStatus, WithdrawalStatus
from app.domain.money import Currency, Money
from app.domain.responsible_gaming import RGLimits
from app.infrastructure.crypto import SeedCipher, get_seed_cipher
from app.infrastructure.db import models as m


def _money(value: Decimal | None, currency: Currency = Currency.USDT) -> Money:
    return Money.of(value if value is not None else Decimal(0), currency)


class CrashRepo:
    def __init__(self, session: AsyncSession, cipher: SeedCipher | None = None) -> None:
        self._s = session
        self._cipher = cipher if cipher is not None else get_seed_cipher()

    def _to_row(self, r: m.CrashRoundModel) -> CrashRoundRow:
        return CrashRoundRow(
            id=r.id,
            server_seed_hex=self._cipher.open(r.server_seed_enc),
            seed_hash=r.seed_hash,
            crash_point=r.crash_point,
            status=r.status,
            prev_hash=r.prev_hash,
            started_at=r.started_at,
            crashed_at=r.crashed_at,
        )

    async def create_round(
        self, server_seed_hex: str, seed_hash: str, crash_point: Decimal, prev_hash: str | None
    ) -> CrashRoundRow:
        row = m.CrashRoundModel(
            server_seed_enc=self._cipher.seal(server_seed_hex),
            seed_hash=seed_hash,
            crash_point=crash_point,
            status="betting",
            prev_hash=prev_hash,
        )
        self._s.add(row)
        await self._s.flush()
        return self._to_row(row)

    async def set_crash_point(self, round_id: int, crash_point: Decimal) -> None:
        await self._s.execute(
            update(m.CrashRoundModel)
            .where(m.CrashRoundModel.id == round_id)
            .values(crash_point=crash_point)
        )

    async def set_status(self, round_id: int, status: str, when: datetime | None = None) -> None:
        values: dict[str, Any] = {"status": status}
        if status == "running":
            values["started_at"] = when or func.now()
        if status in ("crashed", "settled"):
            values["crashed_at"] = when or func.now()
        await self._s.execute(
            update(m.CrashRoundModel).where(m.CrashRoundModel.id == round_id).values(**values)
        )

    async def recent_points(self, limit: int) -> list[Decimal]:
        rows = (
            (
                await self._s.execute(
                    select(m.CrashRoundModel.crash_point)
                    .where(m.CrashRoundModel.status.in_(("crashed", "settled")))
                    .order_by(m.CrashRoundModel.id.desc())
                    .limit(limit)
                )
            )
            .scalars()
            .all()
        )
        return list(rows)

    async def place_bet(
        self, round_id: int, user_id: int, amount: Money, auto_cashout: Decimal | None
    ) -> int:
        existing = (
            await self._s.execute(
                select(m.CrashBetModel.id).where(
                    and_(m.CrashBetModel.round_id == round_id, m.CrashBetModel.user_id == user_id)
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            return existing
        row = m.CrashBetModel(
            round_id=round_id,
            user_id=user_id,
            bet_amount=amount.to_ledger().amount,
            auto_cashout=auto_cashout,
            status="placed",
        )
        self._s.add(row)
        await self._s.flush()
        return row.id

    async def cash_out(self, bet_id: int, multiplier: Decimal, payout: Money) -> None:
        await self._s.execute(
            update(m.CrashBetModel)
            .where(m.CrashBetModel.id == bet_id)
            .values(
                status="cashed_out",
                cashout_multiplier=multiplier,
                payout=payout.to_ledger().amount,
                cashed_out_at=func.now(),
            )
        )

    async def mark_lost(self, round_id: int) -> list[int]:
        rows = (
            (
                await self._s.execute(
                    select(m.CrashBetModel.id).where(
                        and_(
                            m.CrashBetModel.round_id == round_id, m.CrashBetModel.status == "placed"
                        )
                    )
                )
            )
            .scalars()
            .all()
        )
        await self._s.execute(
            update(m.CrashBetModel)
            .where(and_(m.CrashBetModel.round_id == round_id, m.CrashBetModel.status == "placed"))
            .values(status="lost")
        )
        return list(rows)

    async def active_bets(self, round_id: int) -> list[dict[str, Any]]:
        rows = (
            (
                await self._s.execute(
                    select(m.CrashBetModel).where(
                        and_(
                            m.CrashBetModel.round_id == round_id, m.CrashBetModel.status == "placed"
                        )
                    )
                )
            )
            .scalars()
            .all()
        )
        return [
            {
                "id": r.id,
                "user_id": r.user_id,
                "amount": str(r.bet_amount),
                "auto_cashout": str(r.auto_cashout) if r.auto_cashout is not None else None,
            }
            for r in rows
        ]

    async def last_round(self) -> CrashRoundRow | None:
        row = (
            await self._s.execute(
                select(m.CrashRoundModel).order_by(m.CrashRoundModel.id.desc()).limit(1)
            )
        ).scalar_one_or_none()
        return self._to_row(row) if row else None


class DepositRepo:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    @staticmethod
    def _memo(user_id: int) -> str:
        return f"AURUM-{user_id}"

    def _to_row(self, r: m.DepositModel) -> DepositRow:
        return DepositRow(
            id=r.id,
            user_id=r.user_id,
            memo=r.memo,
            tx_hash=r.tx_hash,
            amount=_money(r.amount),
            confirmations=r.confirmations,
            status=DepositStatus(r.status),
            detected_at=r.detected_at,
        )

    async def memo_for_user(self, user_id: int) -> str:
        return self._memo(user_id)

    async def find_user_by_memo(self, memo: str) -> int | None:
        if not memo.startswith("AURUM-"):
            return None
        try:
            uid = int(memo.removeprefix("AURUM-"))
        except ValueError:
            return None
        exists = await self._s.get(m.UserModel, uid)
        return uid if exists else None

    async def upsert_detected(
        self, *, tx_hash: str, memo: str, amount: Money, confirmations: int
    ) -> tuple[DepositRow, bool]:
        user_id = await self.find_user_by_memo(memo)
        if user_id is None:
            raise ValueError(f"no user for memo {memo!r}")
        existing = (
            await self._s.execute(select(m.DepositModel).where(m.DepositModel.tx_hash == tx_hash))
        ).scalar_one_or_none()
        if existing is not None:
            return self._to_row(existing), False
        row = m.DepositModel(
            user_id=user_id,
            memo=memo,
            tx_hash=tx_hash,
            amount=amount.to_ledger().amount,
            confirmations=confirmations,
            status="detected",
        )
        self._s.add(row)
        await self._s.flush()
        return self._to_row(row), True

    async def set_confirmations(self, tx_hash: str, confirmations: int) -> None:
        await self._s.execute(
            update(m.DepositModel)
            .where(m.DepositModel.tx_hash == tx_hash)
            .values(
                confirmations=confirmations,
                status=func.coalesce(
                    func.nullif(m.DepositModel.status, "credited"),
                    m.DepositModel.status,
                ),
            )
        )

    async def mark_credited(self, deposit_id: int) -> None:
        await self._s.execute(
            update(m.DepositModel)
            .where(m.DepositModel.id == deposit_id)
            .values(status="credited", credited_at=func.now())
        )

    async def mark_orphaned(self, deposit_id: int) -> None:
        # Never override a credited deposit: a credit means money already moved.
        await self._s.execute(
            update(m.DepositModel)
            .where(and_(m.DepositModel.id == deposit_id, m.DepositModel.status != "credited"))
            .values(status="orphaned")
        )

    async def mark_flagged(self, deposit_id: int) -> None:
        await self._s.execute(
            update(m.DepositModel)
            .where(and_(m.DepositModel.id == deposit_id, m.DepositModel.status != "credited"))
            .values(status="flagged")
        )

    async def pending(self) -> list[DepositRow]:
        rows = (
            (
                await self._s.execute(
                    select(m.DepositModel).where(
                        m.DepositModel.status.in_(("detected", "confirmed"))
                    )
                )
            )
            .scalars()
            .all()
        )
        return [self._to_row(r) for r in rows]

    async def stale_pending(self, older_than: datetime) -> list[DepositRow]:
        rows = (
            (
                await self._s.execute(
                    select(m.DepositModel).where(
                        and_(
                            m.DepositModel.status.in_(("detected", "confirmed")),
                            m.DepositModel.detected_at < older_than,
                        )
                    )
                )
            )
            .scalars()
            .all()
        )
        return [self._to_row(r) for r in rows]

    async def list_for_user(self, user_id: int, limit: int) -> list[TxView]:
        rows = (
            (
                await self._s.execute(
                    select(m.DepositModel)
                    .where(m.DepositModel.user_id == user_id)
                    .order_by(m.DepositModel.id.desc())
                    .limit(limit)
                )
            )
            .scalars()
            .all()
        )
        return [
            TxView(
                id=r.id,
                kind="deposit",
                amount=_money(r.amount),
                fee=None,
                status=r.status,
                confirmations=r.confirmations,
                confirmations_required=None,
                address=None,
                tx_hash=r.tx_hash,
                created_at=r.detected_at,
            )
            for r in rows
        ]


class WithdrawalRepo:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    def _to_row(self, r: m.WithdrawalModel) -> WithdrawalRow:
        return WithdrawalRow(
            id=r.id,
            user_id=r.user_id,
            to_address=r.to_address,
            amount=_money(r.amount),
            fee=_money(r.fee),
            status=WithdrawalStatus(r.status),
            tx_hash=r.tx_hash,
            idempotency_key=r.idempotency_key,
            created_at=r.created_at,
        )

    async def create(
        self,
        *,
        user_id: int,
        to_address: str,
        amount: Money,
        fee: Money,
        status: WithdrawalStatus,
        idempotency_key: str,
    ) -> tuple[WithdrawalRow, bool]:
        existing = (
            await self._s.execute(
                select(m.WithdrawalModel).where(
                    m.WithdrawalModel.idempotency_key == idempotency_key
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            return self._to_row(existing), False
        row = m.WithdrawalModel(
            user_id=user_id,
            to_address=to_address,
            amount=amount.to_ledger().amount,
            fee=fee.to_ledger().amount,
            status=status.value,
            idempotency_key=idempotency_key,
        )
        self._s.add(row)
        await self._s.flush()
        return self._to_row(row), True

    async def get(self, withdrawal_id: int) -> WithdrawalRow | None:
        row = await self._s.get(m.WithdrawalModel, withdrawal_id)
        return self._to_row(row) if row else None

    async def set_status(
        self, withdrawal_id: int, status: WithdrawalStatus, tx_hash: str | None = None
    ) -> None:
        values: dict[str, Any] = {"status": status.value}
        if tx_hash is not None:
            values["tx_hash"] = tx_hash
        if status in (
            WithdrawalStatus.CONFIRMED,
            WithdrawalStatus.FAILED,
            WithdrawalStatus.REFUNDED,
        ):
            values["finalized_at"] = func.now()
        await self._s.execute(
            update(m.WithdrawalModel).where(m.WithdrawalModel.id == withdrawal_id).values(**values)
        )

    async def _by_status(self, *statuses: WithdrawalStatus) -> list[WithdrawalRow]:
        rows = (
            (
                await self._s.execute(
                    select(m.WithdrawalModel).where(
                        m.WithdrawalModel.status.in_([s.value for s in statuses])
                    )
                )
            )
            .scalars()
            .all()
        )
        return [self._to_row(r) for r in rows]

    async def approved(self) -> list[WithdrawalRow]:
        return await self._by_status(WithdrawalStatus.RESERVED, WithdrawalStatus.APPROVED)

    async def in_review(self) -> list[WithdrawalRow]:
        return await self._by_status(WithdrawalStatus.REVIEW)

    async def in_flight(self) -> list[WithdrawalRow]:
        return await self._by_status(WithdrawalStatus.BROADCAST)

    async def list_for_user(self, user_id: int, limit: int) -> list[TxView]:
        rows = (
            (
                await self._s.execute(
                    select(m.WithdrawalModel)
                    .where(m.WithdrawalModel.user_id == user_id)
                    .order_by(m.WithdrawalModel.id.desc())
                    .limit(limit)
                )
            )
            .scalars()
            .all()
        )
        return [
            TxView(
                id=r.id,
                kind="withdrawal",
                amount=_money(r.amount),
                fee=_money(r.fee),
                status=r.status,
                confirmations=None,
                confirmations_required=None,
                address=r.to_address,
                tx_hash=r.tx_hash,
                created_at=r.created_at,
            )
            for r in rows
        ]

    async def daily_total(self, since: datetime, currency: Currency) -> Money:
        val = (
            await self._s.execute(
                select(func.coalesce(func.sum(m.WithdrawalModel.amount), 0)).where(
                    and_(
                        m.WithdrawalModel.created_at >= since,
                        m.WithdrawalModel.status.notin_(["failed", "refunded"]),
                    )
                )
            )
        ).scalar_one()
        return _money(Decimal(val), currency)

    async def recent_velocity(
        self, user_id: int, since: datetime, currency: Currency
    ) -> WithdrawalVelocity:
        row = (
            await self._s.execute(
                select(
                    func.count(m.WithdrawalModel.id),
                    func.coalesce(func.sum(m.WithdrawalModel.amount), 0),
                ).where(
                    and_(
                        m.WithdrawalModel.user_id == user_id,
                        m.WithdrawalModel.created_at >= since,
                        m.WithdrawalModel.status.notin_(["failed", "refunded"]),
                    )
                )
            )
        ).one()
        count, total = int(row[0]), Decimal(row[1])
        return WithdrawalVelocity(count=count, total=_money(total, currency))


class WithdrawalAddressRepo:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    def _to_view(self, r: m.WithdrawalAddressModel) -> WithdrawalAddressView:
        return WithdrawalAddressView(
            id=r.id, address=r.address, label=r.label, created_at=r.created_at
        )

    async def add_address(
        self, user_id: int, address: str, label: str | None
    ) -> WithdrawalAddressView:
        existing = (
            await self._s.execute(
                select(m.WithdrawalAddressModel).where(
                    and_(
                        m.WithdrawalAddressModel.user_id == user_id,
                        m.WithdrawalAddressModel.address == address,
                    )
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            return self._to_view(existing)
        row = m.WithdrawalAddressModel(user_id=user_id, address=address, label=label)
        self._s.add(row)
        await self._s.flush()
        return self._to_view(row)

    async def list_addresses(self, user_id: int) -> list[WithdrawalAddressView]:
        rows = (
            (
                await self._s.execute(
                    select(m.WithdrawalAddressModel)
                    .where(m.WithdrawalAddressModel.user_id == user_id)
                    .order_by(m.WithdrawalAddressModel.id.desc())
                )
            )
            .scalars()
            .all()
        )
        return [self._to_view(r) for r in rows]

    async def remove_address(self, user_id: int, address_id: int) -> bool:
        row = (
            await self._s.execute(
                select(m.WithdrawalAddressModel).where(
                    and_(
                        m.WithdrawalAddressModel.id == address_id,
                        m.WithdrawalAddressModel.user_id == user_id,
                    )
                )
            )
        ).scalar_one_or_none()
        if row is None:
            return False
        await self._s.delete(row)
        await self._s.flush()
        return True

    async def count(self, user_id: int) -> int:
        val = (
            await self._s.execute(
                select(func.count())
                .select_from(m.WithdrawalAddressModel)
                .where(m.WithdrawalAddressModel.user_id == user_id)
            )
        ).scalar_one()
        return int(val)

    async def is_allowed(self, user_id: int, address: str) -> bool:
        # Back-compat: an empty allow-list permits any (otherwise-valid) address.
        if await self.count(user_id) == 0:
            return True
        match = (
            await self._s.execute(
                select(m.WithdrawalAddressModel.id).where(
                    and_(
                        m.WithdrawalAddressModel.user_id == user_id,
                        m.WithdrawalAddressModel.address == address,
                    )
                )
            )
        ).scalar_one_or_none()
        return match is not None


class OutboxRepo:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def enqueue(self, event_type: str, payload: dict[str, Any]) -> None:
        self._s.add(m.OutboxModel(event_type=event_type, payload=payload, status="pending"))

    async def pending(self, limit: int) -> list[dict[str, Any]]:
        rows = (
            (
                await self._s.execute(
                    select(m.OutboxModel)
                    .where(m.OutboxModel.status == "pending")
                    .order_by(m.OutboxModel.id)
                    .limit(limit)
                    .with_for_update(skip_locked=True)
                )
            )
            .scalars()
            .all()
        )
        return [
            {"id": r.id, "event_type": r.event_type, "payload": r.payload, "attempts": r.attempts}
            for r in rows
        ]

    async def mark_sent(self, event_id: int) -> None:
        await self._s.execute(
            update(m.OutboxModel)
            .where(m.OutboxModel.id == event_id)
            .values(status="sent", sent_at=func.now())
        )

    async def mark_failed(self, event_id: int) -> None:
        await self._s.execute(
            update(m.OutboxModel)
            .where(m.OutboxModel.id == event_id)
            .values(attempts=m.OutboxModel.attempts + 1)
        )


class RGRepo:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def get_limits(self, user_id: int) -> RGLimits:
        row = await self._s.get(m.RGLimitModel, user_id)
        if row is None:
            return RGLimits()
        return RGLimits(
            deposit_daily=_money(row.deposit_daily) if row.deposit_daily is not None else None,
            loss_daily=_money(row.loss_daily) if row.loss_daily is not None else None,
            wager_daily=_money(row.wager_daily) if row.wager_daily is not None else None,
            session_minutes=row.session_minutes,
            self_excluded_until=row.self_excluded_until,
        )

    async def set_limits(self, user_id: int, limits: RGLimits) -> None:
        def amt(m_: Money | None) -> Decimal | None:
            return m_.to_ledger().amount if m_ is not None else None

        await self._s.execute(
            pg_insert(m.RGLimitModel)
            .values(
                user_id=user_id,
                deposit_daily=amt(limits.deposit_daily),
                loss_daily=amt(limits.loss_daily),
                wager_daily=amt(limits.wager_daily),
                session_minutes=limits.session_minutes,
                self_excluded_until=limits.self_excluded_until,
            )
            .on_conflict_do_update(
                index_elements=["user_id"],
                set_={
                    "deposit_daily": amt(limits.deposit_daily),
                    "loss_daily": amt(limits.loss_daily),
                    "wager_daily": amt(limits.wager_daily),
                    "session_minutes": limits.session_minutes,
                },
            )
        )

    async def self_exclude(self, user_id: int, until: datetime) -> None:
        await self._s.execute(
            pg_insert(m.RGLimitModel)
            .values(user_id=user_id, self_excluded_until=until)
            .on_conflict_do_update(index_elements=["user_id"], set_={"self_excluded_until": until})
        )


class AuditRepo:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def record(
        self, actor: str, action: str, entity: str, entity_id: str, data: dict[str, Any]
    ) -> None:
        self._s.add(
            m.AuditLogModel(
                actor=actor, action=action, entity=entity, entity_id=entity_id, data=data
            )
        )


class StatsRepo:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def leaderboard(self, window: str, metric: str, limit: int) -> list[LeaderboardEntry]:
        gr, usr = m.GameRoundModel, m.UserModel
        wagered = func.coalesce(func.sum(gr.bet_amount), 0).label("wagered")
        profit = func.coalesce(func.sum(gr.payout - gr.bet_amount), 0).label("profit")
        stmt = select(usr.username, usr.id, wagered, profit).join(usr, usr.id == gr.user_id)
        if window == "day":
            stmt = stmt.where(gr.created_at >= func.now() - timedelta(days=1))
        elif window == "week":
            stmt = stmt.where(gr.created_at >= func.now() - timedelta(days=7))
        stmt = stmt.group_by(usr.id, usr.username)
        order = profit if metric == "profit" else wagered
        stmt = stmt.order_by(order.desc()).limit(limit)
        rows = (await self._s.execute(stmt)).all()
        return [
            LeaderboardEntry(
                rank=i + 1,
                username=username or f"user{uid}",
                wagered=_money(Decimal(w)),
                profit=_money(Decimal(p)),
            )
            for i, (username, uid, w, p) in enumerate(rows)
        ]

    async def house_pnl(self, currency: Currency) -> dict[str, Money]:
        rows = (
            await self._s.execute(
                select(
                    m.AccountModel.owner_type,
                    func.coalesce(func.sum(m.AccountBalanceModel.amount), 0),
                )
                .join(m.AccountModel, m.AccountModel.id == m.AccountBalanceModel.account_id)
                .where(
                    and_(
                        m.AccountBalanceModel.currency == currency.value,
                        m.AccountModel.owner_type.in_(("house", "fees")),
                    )
                )
                .group_by(m.AccountModel.owner_type)
            )
        ).all()
        out = {owner_type: _money(Decimal(amt), currency) for owner_type, amt in rows}
        ggr = out.get("house", Money.zero(currency))
        fees = out.get("fees", Money.zero(currency))
        return {"ggr": ggr, "fees": fees, "total": ggr + fees}

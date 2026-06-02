"""SQLAlchemy implementations of the application repository ports.

These return domain objects / DTOs, never ORM rows. The ledger repo is the
concurrency-critical one: ``post`` locks the user's balance row ``FOR UPDATE``,
keeps the cached projection equal to ``SUM(entries)`` inside the same transaction,
is idempotent on the transaction key, and refuses to drive a user balance negative.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import and_, func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.dto import Balance, HistoryEntry
from app.application.ports import (
    PostedTransaction,
    RoundRow,
    SeedRow,
    TwoFactorState,
)
from app.domain.entities import User, UserStatus
from app.domain.errors import FairnessError, InsufficientFunds, RoundNotFound
from app.domain.ledger import AccountRef, AccountType, LedgerTransaction
from app.domain.money import Currency, Money
from app.domain.responsible_gaming import DailyTotals
from app.infrastructure.crypto import SeedCipher, get_seed_cipher
from app.infrastructure.db import models as m


def _money(value: Decimal | None, currency: Currency = Currency.USDT) -> Money:
    return Money.of(value if value is not None else Decimal(0), currency)


def _to_user(row: m.UserModel) -> User:
    return User(
        id=row.id,
        telegram_id=row.telegram_id,
        username=row.username,
        status=UserStatus(row.status),
        created_at=row.created_at,
        referred_by=row.referred_by,
        age_ack_at=row.age_ack_at,
    )


class UserRepo:
    def __init__(self, session: AsyncSession, cipher: SeedCipher | None = None) -> None:
        self._s = session
        self._cipher = cipher if cipher is not None else get_seed_cipher()

    async def get(self, user_id: int) -> User | None:
        row = await self._s.get(m.UserModel, user_id)
        return _to_user(row) if row else None

    async def get_by_telegram_id(self, telegram_id: int) -> User | None:
        row = (
            await self._s.execute(select(m.UserModel).where(m.UserModel.telegram_id == telegram_id))
        ).scalar_one_or_none()
        return _to_user(row) if row else None

    async def create(self, telegram_id: int, username: str | None, referred_by: int | None) -> User:
        row = m.UserModel(
            telegram_id=telegram_id, username=username, status="active", referred_by=referred_by
        )
        self._s.add(row)
        await self._s.flush()
        return _to_user(row)

    async def set_status(self, user_id: int, status: UserStatus) -> None:
        await self._s.execute(
            update(m.UserModel).where(m.UserModel.id == user_id).values(status=status.value)
        )

    async def set_age_ack(self, user_id: int, when: datetime) -> None:
        await self._s.execute(
            update(m.UserModel).where(m.UserModel.id == user_id).values(age_ack_at=when)
        )

    async def get_two_factor(self, user_id: int) -> TwoFactorState:
        row = await self._s.get(m.UserModel, user_id)
        if row is None:
            return TwoFactorState(secret=None, enabled=False)
        secret = self._cipher.open(row.totp_secret_enc) if row.totp_secret_enc else None
        return TwoFactorState(secret=secret, enabled=row.totp_enabled)

    async def set_two_factor_secret(self, user_id: int, secret: str) -> None:
        await self._s.execute(
            update(m.UserModel)
            .where(m.UserModel.id == user_id)
            .values(totp_secret_enc=self._cipher.seal(secret), totp_enabled=False)
        )

    async def set_two_factor_enabled(self, user_id: int, enabled: bool) -> None:
        values: dict[str, Any] = {"totp_enabled": enabled}
        if not enabled:
            values["totp_secret_enc"] = None
        await self._s.execute(update(m.UserModel).where(m.UserModel.id == user_id).values(**values))


class LedgerRepo:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def _account_id(self, ref: AccountRef, currency: Currency) -> int:
        stmt = pg_insert(m.AccountModel).values(
            owner_type=ref.type.value, owner_id=ref.owner_id, currency=currency.value
        )
        stmt = stmt.on_conflict_do_nothing(constraint="uq_account_owner_currency")
        await self._s.execute(stmt)
        row = (
            await self._s.execute(
                select(m.AccountModel.id).where(
                    and_(
                        m.AccountModel.owner_type == ref.type.value,
                        m.AccountModel.owner_id.is_(ref.owner_id)
                        if ref.owner_id is None
                        else m.AccountModel.owner_id == ref.owner_id,
                        m.AccountModel.currency == currency.value,
                    )
                )
            )
        ).scalar_one()
        return row

    async def _lock_balance(self, account_id: int, currency: Currency) -> Decimal:
        # ensure a balance row exists, then lock it FOR UPDATE
        await self._s.execute(
            pg_insert(m.AccountBalanceModel)
            .values(account_id=account_id, currency=currency.value, amount=Decimal(0))
            .on_conflict_do_nothing(index_elements=["account_id", "currency"])
        )
        return (
            await self._s.execute(
                select(m.AccountBalanceModel.amount)
                .where(
                    and_(
                        m.AccountBalanceModel.account_id == account_id,
                        m.AccountBalanceModel.currency == currency.value,
                    )
                )
                .with_for_update()
            )
        ).scalar_one()

    async def post(
        self, txn: LedgerTransaction, *, lock_user: int | None = None
    ) -> PostedTransaction:
        existing = (
            await self._s.execute(
                select(m.LedgerTransactionModel.id).where(
                    m.LedgerTransactionModel.idempotency_key == txn.idempotency_key
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            return PostedTransaction(
                id=existing, idempotency_key=txn.idempotency_key, replayed=True
            )

        currency = txn.currency
        if lock_user is not None:
            user_account = await self._account_id(AccountRef.user(lock_user), currency)
            await self._lock_balance(user_account, currency)

        # Sequential replays are short-circuited by the pre-check above (and by the
        # round-level idempotency in the use cases). The UNIQUE constraint on
        # idempotency_key is the final backstop for a pathological concurrent race;
        # an IntegrityError there propagates and maps to HTTP 409.
        tx_model = m.LedgerTransactionModel(
            type=txn.type.value,
            idempotency_key=txn.idempotency_key,
            reference=txn.reference,
            meta=dict(txn.metadata),
        )
        self._s.add(tx_model)
        await self._s.flush()

        for entry in txn.entries:
            cur = entry.amount.currency
            account_id = await self._account_id(entry.account, cur)
            self._s.add(
                m.LedgerEntryModel(
                    transaction_id=tx_model.id,
                    account_id=account_id,
                    amount=entry.amount.to_ledger().amount,
                    currency=cur.value,
                )
            )
            new_balance = await self._upsert_balance(
                account_id, cur, entry.amount.to_ledger().amount
            )
            if entry.account.type is AccountType.USER and new_balance < 0:
                raise InsufficientFunds(f"user {entry.account.owner_id} balance would go negative")
        await self._s.flush()
        return PostedTransaction(
            id=tx_model.id, idempotency_key=txn.idempotency_key, replayed=False
        )

    async def _upsert_balance(self, account_id: int, currency: Currency, delta: Decimal) -> Decimal:
        stmt = (
            pg_insert(m.AccountBalanceModel)
            .values(account_id=account_id, currency=currency.value, amount=delta)
            .on_conflict_do_update(
                index_elements=["account_id", "currency"],
                set_={"amount": m.AccountBalanceModel.amount + delta},
            )
            .returning(m.AccountBalanceModel.amount)
        )
        return (await self._s.execute(stmt)).scalar_one()

    async def balance(self, ref: AccountRef, currency: Currency) -> Money:
        return await self.system_balance(ref, currency)

    async def system_balance(self, ref: AccountRef, currency: Currency) -> Money:
        account_id = (
            await self._s.execute(
                select(m.AccountModel.id).where(
                    and_(
                        m.AccountModel.owner_type == ref.type.value,
                        m.AccountModel.owner_id.is_(ref.owner_id)
                        if ref.owner_id is None
                        else m.AccountModel.owner_id == ref.owner_id,
                        m.AccountModel.currency == currency.value,
                    )
                )
            )
        ).scalar_one_or_none()
        if account_id is None:
            return Money.zero(currency)
        amt = (
            await self._s.execute(
                select(m.AccountBalanceModel.amount).where(
                    and_(
                        m.AccountBalanceModel.account_id == account_id,
                        m.AccountBalanceModel.currency == currency.value,
                    )
                )
            )
        ).scalar_one_or_none()
        return _money(amt, currency)

    async def balances_for_user(self, user_id: int) -> list[Balance]:
        rows = (
            await self._s.execute(
                select(m.AccountBalanceModel.currency, m.AccountBalanceModel.amount)
                .join(m.AccountModel, m.AccountModel.id == m.AccountBalanceModel.account_id)
                .where(
                    and_(
                        m.AccountModel.owner_type == AccountType.USER.value,
                        m.AccountModel.owner_id == user_id,
                    )
                )
            )
        ).all()
        if not rows:
            return [Balance(Currency.USDT, Money.zero(Currency.USDT))]
        return [Balance(Currency(c), _money(a, Currency(c))) for c, a in rows]

    async def daily_totals(self, user_id: int, since: datetime, currency: Currency) -> DailyTotals:
        entry, trans = m.LedgerEntryModel, m.LedgerTransactionModel
        account_id = (
            await self._s.execute(
                select(m.AccountModel.id).where(
                    and_(
                        m.AccountModel.owner_type == AccountType.USER.value,
                        m.AccountModel.owner_id == user_id,
                        m.AccountModel.currency == currency.value,
                    )
                )
            )
        ).scalar_one_or_none()
        if account_id is None:
            z = Money.zero(currency)
            return DailyTotals(z, z, z)

        async def total(tx_type: str, positive: bool) -> Decimal:
            cond = entry.amount > 0 if positive else entry.amount < 0
            val = (
                await self._s.execute(
                    select(func.coalesce(func.sum(entry.amount), 0))
                    .join(trans, trans.id == entry.transaction_id)
                    .where(
                        and_(
                            entry.account_id == account_id,
                            trans.type == tx_type,
                            trans.created_at >= since,
                            cond,
                        )
                    )
                )
            ).scalar_one()
            return Decimal(val)

        deposited = await total("deposit", positive=True)
        wagered = -(await total("bet", positive=False))  # user debits are negative
        won = await total("payout", positive=True)
        net_loss = max(Decimal(0), wagered - won)
        return DailyTotals(
            deposited=_money(deposited, currency),
            wagered=_money(wagered, currency),
            net_loss=_money(net_loss, currency),
        )

    async def reconcile(self, currency: Currency) -> dict[str, Money]:
        rows = (
            await self._s.execute(
                select(
                    m.AccountModel.owner_type,
                    func.coalesce(func.sum(m.AccountBalanceModel.amount), 0),
                )
                .join(m.AccountModel, m.AccountModel.id == m.AccountBalanceModel.account_id)
                .where(m.AccountBalanceModel.currency == currency.value)
                .group_by(m.AccountModel.owner_type)
            )
        ).all()
        out = {owner_type: _money(Decimal(amt), currency) for owner_type, amt in rows}
        total = Money.zero(currency)
        for v in out.values():
            total = total + v
        out["total"] = total
        return out


class FairnessRepo:
    """Persists fairness seeds with the server seed encrypted at rest.

    ``server_seed_enc`` stores a ``v1:`` ciphertext token; reads transparently
    decrypt it back to the plaintext hex the fairness/games code expects (and that
    rotate/reveal surface to the user). Legacy plaintext rows decrypt as-is and
    re-seal on the next write.
    """

    def __init__(self, session: AsyncSession, cipher: SeedCipher | None = None) -> None:
        self._s = session
        self._cipher = cipher if cipher is not None else get_seed_cipher()

    def _to_row(self, r: m.FairnessSeedModel) -> SeedRow:
        return SeedRow(
            id=r.id,
            user_id=r.user_id,
            server_seed_hex=self._cipher.open(r.server_seed_enc),
            server_seed_hash=r.server_seed_hash,
            client_seed=r.client_seed,
            nonce=r.nonce,
            active=r.active,
            revealed_at=r.revealed_at,
        )

    async def _active_model(
        self, user_id: int, *, lock: bool = False
    ) -> m.FairnessSeedModel | None:
        stmt = select(m.FairnessSeedModel).where(
            and_(m.FairnessSeedModel.user_id == user_id, m.FairnessSeedModel.active.is_(True))
        )
        if lock:
            stmt = stmt.with_for_update()
        return (await self._s.execute(stmt)).scalar_one_or_none()

    async def get_active(self, user_id: int) -> SeedRow | None:
        row = await self._active_model(user_id)
        return self._to_row(row) if row else None

    async def create_active(
        self, user_id: int, server_seed_hex: str, server_seed_hash: str, client_seed: str
    ) -> SeedRow:
        row = m.FairnessSeedModel(
            user_id=user_id,
            server_seed_enc=self._cipher.seal(server_seed_hex),
            server_seed_hash=server_seed_hash,
            client_seed=client_seed,
            nonce=0,
            active=True,
        )
        self._s.add(row)
        await self._s.flush()
        return self._to_row(row)

    async def reserve_nonce(self, user_id: int) -> SeedRow:
        row = await self._active_model(user_id, lock=True)
        if row is None:
            raise FairnessError("no active seed for user")
        used = self._to_row(row)
        row.nonce += 1
        await self._s.flush()
        return used  # the nonce to use is the value before increment

    async def set_client_seed(self, user_id: int, client_seed: str) -> SeedRow:
        row = await self._active_model(user_id, lock=True)
        if row is None:
            raise FairnessError("no active seed for user")
        row.client_seed = client_seed
        await self._s.flush()
        return self._to_row(row)

    async def rotate(
        self, user_id: int, new_server_seed_hex: str, new_hash: str, when: datetime
    ) -> tuple[SeedRow, SeedRow]:
        old = await self._active_model(user_id, lock=True)
        if old is None:
            raise FairnessError("no active seed for user")
        old.active = False
        old.revealed_at = when
        revealed = self._to_row(old)
        fresh = await self.create_active(user_id, new_server_seed_hex, new_hash, old.client_seed)
        return revealed, fresh


class RoundRepo:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    def _to_row(self, r: m.GameRoundModel) -> RoundRow:
        return RoundRow(
            id=r.id,
            user_id=r.user_id,
            game=r.game,
            bet_amount=_money(r.bet_amount),
            seed_id=r.seed_id,
            client_seed=r.client_seed,
            nonce=r.nonce,
            params=r.params,
            result=r.result,
            payout=_money(r.payout),
            multiplier=r.multiplier,
            status=r.status,
            created_at=r.created_at,
            server_seed_hash=r.server_seed_hash,
        )

    async def create(self, **kw: Any) -> RoundRow:
        bet: Money = kw["bet_amount"]
        payout: Money = kw["payout"]
        row = m.GameRoundModel(
            user_id=kw["user_id"],
            game=kw["game"],
            bet_amount=bet.to_ledger().amount,
            currency=bet.currency.value,
            seed_id=kw["seed_id"],
            client_seed=kw["client_seed"],
            nonce=kw["nonce"],
            params=kw["params"],
            result=kw["result"],
            payout=payout.to_ledger().amount,
            multiplier=kw["multiplier"],
            status=kw["status"],
            server_seed_hash=kw["server_seed_hash"],
            idempotency_key=kw["idempotency_key"],
        )
        self._s.add(row)
        await self._s.flush()
        return self._to_row(row)

    async def get_by_idempotency(self, idempotency_key: str) -> RoundRow | None:
        row = (
            await self._s.execute(
                select(m.GameRoundModel).where(m.GameRoundModel.idempotency_key == idempotency_key)
            )
        ).scalar_one_or_none()
        return self._to_row(row) if row else None

    async def get_open(self, round_id: int, user_id: int) -> RoundRow | None:
        row = (
            await self._s.execute(
                select(m.GameRoundModel)
                .where(and_(m.GameRoundModel.id == round_id, m.GameRoundModel.user_id == user_id))
                .with_for_update()
            )
        ).scalar_one_or_none()
        return self._to_row(row) if row else None

    async def update(
        self,
        round_id: int,
        *,
        result: dict[str, Any],
        payout: Money,
        multiplier: Decimal,
        status: str,
    ) -> RoundRow:
        row = await self._s.get(m.GameRoundModel, round_id)
        if row is None:
            raise RoundNotFound()
        row.result = result
        row.payout = payout.to_ledger().amount
        row.multiplier = multiplier
        row.status = status
        if status != "open":
            row.settled_at = func.now()
        await self._s.flush()
        return self._to_row(row)

    async def history(
        self, user_id: int, game: str | None, cursor: int | None, limit: int
    ) -> list[HistoryEntry]:
        stmt = select(m.GameRoundModel).where(m.GameRoundModel.user_id == user_id)
        if game:
            stmt = stmt.where(m.GameRoundModel.game == game)
        if cursor:
            stmt = stmt.where(m.GameRoundModel.id < cursor)
        stmt = stmt.order_by(m.GameRoundModel.id.desc()).limit(min(limit, 100))
        rows = (await self._s.execute(stmt)).scalars().all()
        return [
            HistoryEntry(
                round_id=r.id,
                game=r.game,
                bet_amount=_money(r.bet_amount),
                multiplier=r.multiplier,
                payout=_money(r.payout),
                won=_money(r.payout) > _money(r.bet_amount),
                created_at=r.created_at,
                nonce=r.nonce,
                seed_hash=r.server_seed_hash,
            )
            for r in rows
        ]

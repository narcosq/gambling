"""In-memory fakes implementing the application ports.

These back the fast, DB-free application/use-case tests (idempotency replay,
insufficient funds, mines races, withdrawal refund, RG enforcement). The ledger
fake enforces the same invariants as the real repo — atomic posting, idempotency,
and a non-negative user-balance guard — using the domain's own projection.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from types import TracebackType
from typing import Any

from app.application.dto import (
    Balance,
    HistoryEntry,
    LeaderboardEntry,
    TxView,
    WithdrawalAddressView,
)
from app.application.ports import (
    CrashRoundRow,
    DepositRow,
    OperatorConfig,
    PostedTransaction,
    RoundRow,
    SeedRow,
    SessionActivity,
    TwoFactorState,
    UnitOfWork,
    WithdrawalRow,
)
from app.domain.aml import WithdrawalVelocity
from app.domain.entities import DepositStatus, User, UserStatus, WithdrawalStatus
from app.domain.errors import FairnessError, InsufficientFunds, RoundNotFound
from app.domain.ledger import AccountRef, AccountType, Entry, LedgerTransaction, project_balance
from app.domain.money import Currency, Money
from app.domain.responsible_gaming import DailyTotals, RGLimits


class FakeClock:
    def __init__(self, now: datetime | None = None) -> None:
        self._now = now or datetime(2026, 5, 31, 12, 0, tzinfo=UTC)

    def now(self) -> datetime:
        return self._now

    def advance(self, **kw: float) -> None:
        self._now = self._now + timedelta(**kw)


class FakeSessionStore:
    def __init__(self) -> None:
        self._s: set[str] = set()

    async def create(self, user_id: int, ttl: int) -> str:
        sid = f"sess-{user_id}-{len(self._s)}"
        self._s.add(f"{user_id}:{sid}")
        return sid

    async def is_valid(self, user_id: int, session_id: str) -> bool:
        return f"{user_id}:{session_id}" in self._s

    async def revoke(self, user_id: int, session_id: str) -> None:
        self._s.discard(f"{user_id}:{session_id}")


class FakeSessionActivityStore:
    """In-memory mirror of the RG session-activity store used by use-case tests."""

    def __init__(self, *, idle_timeout: int = 1800, max_minutes: int = 24 * 60) -> None:
        self._idle = idle_timeout
        self._max_minutes = max_minutes
        # user_id -> {"start": epoch, "last": epoch, "reminder": epoch}
        self._s: dict[int, dict[str, int]] = {}

    async def touch(self, user_id: int, now: datetime) -> None:
        ts = int(now.timestamp())
        cur = self._s.get(user_id)
        if cur is not None and ts - cur["last"] <= self._idle:
            cur["last"] = ts
        else:
            self._s[user_id] = {"start": ts, "last": ts, "reminder": ts}

    async def session_minutes(self, user_id: int, now: datetime) -> int:
        ts = int(now.timestamp())
        cur = self._s.get(user_id)
        if cur is None or ts - cur["last"] > self._idle:
            return 0
        return min(max(0, (ts - cur["start"]) // 60), self._max_minutes)

    async def active_sessions(self, now: datetime) -> list[SessionActivity]:
        ts = int(now.timestamp())
        out: list[SessionActivity] = []
        for uid, cur in self._s.items():
            if ts - cur["last"] > self._idle:
                continue
            out.append(
                SessionActivity(
                    user_id=uid,
                    minutes=min(max(0, (ts - cur["start"]) // 60), self._max_minutes),
                    minutes_since_reminder=max(0, (ts - cur["reminder"]) // 60),
                )
            )
        return out

    async def mark_reality_check(self, user_id: int, now: datetime) -> None:
        cur = self._s.get(user_id)
        if cur is not None:
            cur["reminder"] = int(now.timestamp())


class FakeOperatorConfig:
    """In-memory operator controls: game kill switches, limits, withdrawals breaker."""

    _ALLOWED_LIMITS = ("min_bet", "max_bet", "max_withdrawal")

    def __init__(self) -> None:
        self._disabled: set[str] = set()
        self._limits: dict[str, Decimal] = {}
        self._halted = False

    async def is_game_enabled(self, game: str) -> bool:
        return game not in self._disabled

    async def set_game_enabled(self, game: str, enabled: bool) -> bool:
        if enabled:
            self._disabled.discard(game)
        else:
            self._disabled.add(game)
        return enabled

    async def set_limit(self, name: str, value: Decimal | None) -> None:
        if name not in self._ALLOWED_LIMITS:
            raise ValueError(f"unknown limit override: {name}")
        if value is None:
            self._limits.pop(name, None)
        else:
            self._limits[name] = value

    async def get_limits(self) -> dict[str, Decimal]:
        return dict(self._limits)

    async def halt_withdrawals(self, reason: str) -> None:
        self._halted = True

    async def clear_withdrawals_halt(self) -> None:
        self._halted = False

    async def withdrawals_halted(self) -> bool:
        return self._halted

    async def get_config(self) -> OperatorConfig:
        return OperatorConfig(
            disabled_games=tuple(sorted(self._disabled)),
            limits=dict(self._limits),
            withdrawals_halted=self._halted,
        )


class FakeDB:
    """Shared in-memory state across unit-of-work instances."""

    def __init__(self) -> None:
        self.users: dict[int, User] = {}
        self.next_user_id = 1
        self.postings: list[tuple[Entry, str, datetime]] = []
        self.txn_keys: set[str] = set()
        self.seeds: dict[int, dict[str, Any]] = {}
        self.next_seed_id = 1
        self.rounds: dict[int, dict[str, Any]] = {}
        self.rounds_by_idem: dict[str, int] = {}
        self.next_round_id = 1
        self.crash_rounds: dict[int, dict[str, Any]] = {}
        self.next_crash_round = 1
        self.crash_bets: dict[int, dict[str, Any]] = {}
        self.next_crash_bet = 1
        self.deposits: list[dict[str, Any]] = []
        self.next_deposit = 1
        self.withdrawals: dict[int, dict[str, Any]] = {}
        self.next_withdrawal = 1
        self.withdrawal_addresses: dict[int, dict[str, Any]] = {}
        self.next_withdrawal_address = 1
        self.two_factor: dict[int, dict[str, Any]] = {}
        self.outbox: list[dict[str, Any]] = []
        self.next_outbox = 1
        self.rg: dict[int, RGLimits] = {}
        self.audit: list[dict[str, Any]] = []

    @property
    def entries(self) -> list[Entry]:
        return [p[0] for p in self.postings]


def _q(m: Money) -> Money:
    return m.to_ledger()


class FakeLedgerRepo:
    def __init__(self, db: FakeDB, clock: FakeClock) -> None:
        self.db = db
        self.clock = clock

    async def post(
        self, txn: LedgerTransaction, *, lock_user: int | None = None
    ) -> PostedTransaction:
        if txn.idempotency_key in self.db.txn_keys:
            return PostedTransaction(id=-1, idempotency_key=txn.idempotency_key, replayed=True)
        start = len(self.db.postings)
        now = self.clock.now()
        for e in txn.entries:
            self.db.postings.append((e, txn.type.value, now))
        # non-negative user-balance guard (atomic: rollback on violation)
        user_refs = {e.account for e in txn.entries if e.account.type is AccountType.USER}
        for ref in user_refs:
            if project_balance(self.db.entries, ref, txn.currency).is_negative:
                del self.db.postings[start:]
                raise InsufficientFunds(f"user {ref.owner_id} balance would go negative")
        self.db.txn_keys.add(txn.idempotency_key)
        return PostedTransaction(id=start, idempotency_key=txn.idempotency_key, replayed=False)

    async def balance(self, ref: AccountRef, currency: Currency) -> Money:
        return project_balance(self.db.entries, ref, currency)

    async def system_balance(self, ref: AccountRef, currency: Currency) -> Money:
        return project_balance(self.db.entries, ref, currency)

    async def balances_for_user(self, user_id: int) -> list[Balance]:
        bal = project_balance(self.db.entries, AccountRef.user(user_id), Currency.USDT)
        return [Balance(Currency.USDT, bal)]

    async def daily_totals(self, user_id: int, since: datetime, currency: Currency) -> DailyTotals:
        ref = AccountRef.user(user_id)
        deposited = Money.zero(currency)
        wagered = Money.zero(currency)
        won = Money.zero(currency)
        for entry, ttype, when in self.db.postings:
            if entry.account != ref or entry.amount.currency is not currency or when < since:
                continue
            if ttype == "deposit" and entry.amount.is_positive:
                deposited = deposited + entry.amount
            elif ttype == "bet" and entry.amount.is_negative:
                wagered = wagered + (-entry.amount)
            elif ttype == "payout" and entry.amount.is_positive:
                won = won + entry.amount
        net_loss = wagered - won
        if net_loss.is_negative:
            net_loss = Money.zero(currency)
        return DailyTotals(deposited=deposited, wagered=wagered, net_loss=net_loss)

    async def reconcile(self, currency: Currency) -> dict[str, Money]:
        out: dict[str, Money] = {}
        for entry in self.db.entries:
            if entry.amount.currency is not currency:
                continue
            key = entry.account.type.value
            out[key] = out.get(key, Money.zero(currency)) + entry.amount
        total = Money.zero(currency)
        for v in out.values():
            total = total + v
        out["total"] = total
        return out


class FakeUserRepo:
    def __init__(self, db: FakeDB, clock: FakeClock) -> None:
        self.db = db
        self.clock = clock

    async def get(self, user_id: int) -> User | None:
        return self.db.users.get(user_id)

    async def get_by_telegram_id(self, telegram_id: int) -> User | None:
        return next((u for u in self.db.users.values() if u.telegram_id == telegram_id), None)

    async def create(self, telegram_id: int, username: str | None, referred_by: int | None) -> User:
        uid = self.db.next_user_id
        self.db.next_user_id += 1
        user = User(
            id=uid,
            telegram_id=telegram_id,
            username=username,
            status=UserStatus.ACTIVE,
            created_at=self.clock.now(),
            referred_by=referred_by,
            age_ack_at=None,
        )
        self.db.users[uid] = user
        return user

    async def set_status(self, user_id: int, status: UserStatus) -> None:
        u = self.db.users[user_id]
        self.db.users[user_id] = User(
            u.id, u.telegram_id, u.username, status, u.created_at, u.referred_by, u.age_ack_at
        )

    async def set_age_ack(self, user_id: int, when: datetime) -> None:
        u = self.db.users[user_id]
        self.db.users[user_id] = User(
            u.id, u.telegram_id, u.username, u.status, u.created_at, u.referred_by, when
        )

    async def get_two_factor(self, user_id: int) -> TwoFactorState:
        tf = self.db.two_factor.get(user_id)
        if tf is None:
            return TwoFactorState(secret=None, enabled=False)
        return TwoFactorState(secret=tf["secret"], enabled=tf["enabled"])

    async def set_two_factor_secret(self, user_id: int, secret: str) -> None:
        self.db.two_factor[user_id] = {"secret": secret, "enabled": False}

    async def set_two_factor_enabled(self, user_id: int, enabled: bool) -> None:
        tf = self.db.two_factor.get(user_id, {"secret": None, "enabled": False})
        tf["enabled"] = enabled
        if not enabled:
            tf["secret"] = None
        self.db.two_factor[user_id] = tf


class FakeWithdrawalAddressRepo:
    def __init__(self, db: FakeDB) -> None:
        self.db = db

    def _view(self, a: dict[str, Any]) -> WithdrawalAddressView:
        return WithdrawalAddressView(
            id=a["id"], address=a["address"], label=a["label"], created_at=a["created_at"]
        )

    async def add_address(
        self, user_id: int, address: str, label: str | None
    ) -> WithdrawalAddressView:
        for a in self.db.withdrawal_addresses.values():
            if a["user_id"] == user_id and a["address"] == address:
                return self._view(a)
        aid = self.db.next_withdrawal_address
        self.db.next_withdrawal_address += 1
        a = {
            "id": aid,
            "user_id": user_id,
            "address": address,
            "label": label,
            "created_at": datetime(2026, 5, 31, 12, 0, tzinfo=UTC),
        }
        self.db.withdrawal_addresses[aid] = a
        return self._view(a)

    async def list_addresses(self, user_id: int) -> list[WithdrawalAddressView]:
        rows = [a for a in self.db.withdrawal_addresses.values() if a["user_id"] == user_id]
        rows.sort(key=lambda a: a["id"], reverse=True)
        return [self._view(a) for a in rows]

    async def remove_address(self, user_id: int, address_id: int) -> bool:
        a = self.db.withdrawal_addresses.get(address_id)
        if a is None or a["user_id"] != user_id:
            return False
        del self.db.withdrawal_addresses[address_id]
        return True

    async def count(self, user_id: int) -> int:
        return sum(1 for a in self.db.withdrawal_addresses.values() if a["user_id"] == user_id)

    async def is_allowed(self, user_id: int, address: str) -> bool:
        if await self.count(user_id) == 0:
            return True
        return any(
            a["user_id"] == user_id and a["address"] == address
            for a in self.db.withdrawal_addresses.values()
        )


class FakeFairnessRepo:
    def __init__(self, db: FakeDB) -> None:
        self.db = db

    def _row(self, s: dict[str, Any]) -> SeedRow:
        return SeedRow(
            id=s["id"],
            user_id=s["user_id"],
            server_seed_hex=s["server_seed_hex"],
            server_seed_hash=s["server_seed_hash"],
            client_seed=s["client_seed"],
            nonce=s["nonce"],
            active=s["active"],
            revealed_at=s["revealed_at"],
        )

    async def get_active(self, user_id: int) -> SeedRow | None:
        s = self.db.seeds.get(user_id)
        return self._row(s) if s and s["active"] else None

    async def create_active(
        self, user_id: int, server_seed_hex: str, server_seed_hash: str, client_seed: str
    ) -> SeedRow:
        sid = self.db.next_seed_id
        self.db.next_seed_id += 1
        s = {
            "id": sid,
            "user_id": user_id,
            "server_seed_hex": server_seed_hex,
            "server_seed_hash": server_seed_hash,
            "client_seed": client_seed,
            "nonce": 0,
            "active": True,
            "revealed_at": None,
        }
        self.db.seeds[user_id] = s
        return self._row(s)

    async def reserve_nonce(self, user_id: int) -> SeedRow:
        s = self.db.seeds.get(user_id)
        if s is None or not s["active"]:
            raise FairnessError("no active seed")
        used = self._row(s)
        s["nonce"] += 1
        return used

    async def set_client_seed(self, user_id: int, client_seed: str) -> SeedRow:
        s = self.db.seeds[user_id]
        s["client_seed"] = client_seed
        return self._row(s)

    async def rotate(
        self, user_id: int, new_server_seed_hex: str, new_hash: str, when: datetime
    ) -> tuple[SeedRow, SeedRow]:
        old = self.db.seeds[user_id]
        old["active"] = False
        old["revealed_at"] = when
        revealed = self._row(old)
        fresh = await self.create_active(user_id, new_server_seed_hex, new_hash, old["client_seed"])
        return revealed, fresh


class FakeRoundRepo:
    def __init__(self, db: FakeDB, clock: FakeClock) -> None:
        self.db = db
        self.clock = clock

    def _row(self, r: dict[str, Any]) -> RoundRow:
        return RoundRow(
            id=r["id"],
            user_id=r["user_id"],
            game=r["game"],
            bet_amount=r["bet_amount"],
            seed_id=r["seed_id"],
            client_seed=r["client_seed"],
            nonce=r["nonce"],
            params=r["params"],
            result=r["result"],
            payout=r["payout"],
            multiplier=r["multiplier"],
            status=r["status"],
            created_at=r["created_at"],
            server_seed_hash=r["server_seed_hash"],
        )

    async def create(self, **kw: Any) -> RoundRow:
        rid = self.db.next_round_id
        self.db.next_round_id += 1
        r = {**kw, "id": rid, "created_at": self.clock.now()}
        self.db.rounds[rid] = r
        self.db.rounds_by_idem[kw["idempotency_key"]] = rid
        return self._row(r)

    async def get_by_idempotency(self, idempotency_key: str) -> RoundRow | None:
        rid = self.db.rounds_by_idem.get(idempotency_key)
        return self._row(self.db.rounds[rid]) if rid else None

    async def get_open(self, round_id: int, user_id: int) -> RoundRow | None:
        r = self.db.rounds.get(round_id)
        if r is None or r["user_id"] != user_id:
            return None
        return self._row(r)

    async def update(
        self,
        round_id: int,
        *,
        result: dict[str, Any],
        payout: Money,
        multiplier: Decimal,
        status: str,
    ) -> RoundRow:
        r = self.db.rounds.get(round_id)
        if r is None:
            raise RoundNotFound()
        r.update(result=result, payout=payout, multiplier=multiplier, status=status)
        return self._row(r)

    async def history(
        self, user_id: int, game: str | None, cursor: int | None, limit: int
    ) -> list[HistoryEntry]:
        rows = sorted(
            (r for r in self.db.rounds.values() if r["user_id"] == user_id),
            key=lambda r: r["id"],
            reverse=True,
        )
        out = []
        for r in rows[:limit]:
            if game and r["game"] != game:
                continue
            out.append(
                HistoryEntry(
                    round_id=r["id"],
                    game=r["game"],
                    bet_amount=r["bet_amount"],
                    multiplier=r["multiplier"],
                    payout=r["payout"],
                    won=r["payout"] > r["bet_amount"],
                    created_at=r["created_at"],
                    nonce=r["nonce"],
                    seed_hash=r["server_seed_hash"],
                )
            )
        return out


class FakeCrashRepo:
    def __init__(self, db: FakeDB, clock: FakeClock) -> None:
        self.db = db
        self.clock = clock

    def _row(self, r: dict[str, Any]) -> CrashRoundRow:
        return CrashRoundRow(
            id=r["id"],
            server_seed_hex=r["server_seed_hex"],
            seed_hash=r["seed_hash"],
            crash_point=r["crash_point"],
            status=r["status"],
            prev_hash=r["prev_hash"],
            started_at=r["started_at"],
            crashed_at=r["crashed_at"],
        )

    async def create_round(
        self, server_seed_hex: str, seed_hash: str, crash_point: Decimal, prev_hash: str | None
    ) -> CrashRoundRow:
        rid = self.db.next_crash_round
        self.db.next_crash_round += 1
        r = {
            "id": rid,
            "server_seed_hex": server_seed_hex,
            "seed_hash": seed_hash,
            "crash_point": crash_point,
            "status": "betting",
            "prev_hash": prev_hash,
            "started_at": None,
            "crashed_at": None,
        }
        self.db.crash_rounds[rid] = r
        return self._row(r)

    async def set_crash_point(self, round_id: int, crash_point: Decimal) -> None:
        self.db.crash_rounds[round_id]["crash_point"] = crash_point

    async def set_status(self, round_id: int, status: str, when: datetime | None = None) -> None:
        self.db.crash_rounds[round_id]["status"] = status

    async def recent_points(self, limit: int) -> list[Decimal]:
        return [
            r["crash_point"]
            for r in sorted(self.db.crash_rounds.values(), key=lambda r: r["id"], reverse=True)
            if r["status"] in ("crashed", "settled")
        ][:limit]

    async def place_bet(
        self, round_id: int, user_id: int, amount: Money, auto_cashout: Decimal | None
    ) -> int:
        for bid, b in self.db.crash_bets.items():
            if b["round_id"] == round_id and b["user_id"] == user_id:
                return bid
        bid = self.db.next_crash_bet
        self.db.next_crash_bet += 1
        self.db.crash_bets[bid] = {
            "id": bid,
            "round_id": round_id,
            "user_id": user_id,
            "amount": str(amount.amount),
            "auto_cashout": str(auto_cashout) if auto_cashout else None,
            "status": "placed",
        }
        return bid

    async def cash_out(self, bet_id: int, multiplier: Decimal, payout: Money) -> None:
        self.db.crash_bets[bet_id]["status"] = "cashed_out"

    async def mark_lost(self, round_id: int) -> list[int]:
        lost = []
        for bid, b in self.db.crash_bets.items():
            if b["round_id"] == round_id and b["status"] == "placed":
                b["status"] = "lost"
                lost.append(bid)
        return lost

    async def active_bets(self, round_id: int) -> list[dict[str, Any]]:
        return [
            {
                "id": b["id"],
                "user_id": b["user_id"],
                "amount": b["amount"],
                "auto_cashout": b["auto_cashout"],
            }
            for b in self.db.crash_bets.values()
            if b["round_id"] == round_id and b["status"] == "placed"
        ]

    async def last_round(self) -> CrashRoundRow | None:
        if not self.db.crash_rounds:
            return None
        return self._row(max(self.db.crash_rounds.values(), key=lambda r: r["id"]))


class FakeDepositRepo:
    def __init__(self, db: FakeDB, clock: FakeClock) -> None:
        self.db = db
        self.clock = clock

    @staticmethod
    def _memo(user_id: int) -> str:
        return f"AURUM-{user_id}"

    async def memo_for_user(self, user_id: int) -> str:
        return self._memo(user_id)

    async def find_user_by_memo(self, memo: str) -> int | None:
        if not memo.startswith("AURUM-"):
            return None
        try:
            uid = int(memo.removeprefix("AURUM-"))
        except ValueError:
            return None
        return uid if uid in self.db.users else None

    def _row(self, d: dict[str, Any]) -> DepositRow:
        return DepositRow(
            id=d["id"],
            user_id=d["user_id"],
            memo=d["memo"],
            tx_hash=d["tx_hash"],
            amount=d["amount"],
            confirmations=d["confirmations"],
            status=DepositStatus(d["status"]),
            detected_at=d.get("detected_at"),
        )

    async def upsert_detected(
        self, *, tx_hash: str, memo: str, amount: Money, confirmations: int
    ) -> tuple[DepositRow, bool]:
        for d in self.db.deposits:
            if d["tx_hash"] == tx_hash:
                return self._row(d), False
        uid = await self.find_user_by_memo(memo)
        d = {
            "id": self.db.next_deposit,
            "user_id": uid,
            "memo": memo,
            "tx_hash": tx_hash,
            "amount": amount,
            "confirmations": confirmations,
            "status": "detected",
            "detected_at": self.clock.now(),
        }
        self.db.next_deposit += 1
        self.db.deposits.append(d)
        return self._row(d), True

    async def set_confirmations(self, tx_hash: str, confirmations: int) -> None:
        for d in self.db.deposits:
            if d["tx_hash"] == tx_hash and d["status"] != "credited":
                d["confirmations"] = confirmations

    async def mark_credited(self, deposit_id: int) -> None:
        for d in self.db.deposits:
            if d["id"] == deposit_id:
                d["status"] = "credited"

    async def mark_orphaned(self, deposit_id: int) -> None:
        for d in self.db.deposits:
            if d["id"] == deposit_id and d["status"] != "credited":
                d["status"] = "orphaned"

    async def mark_flagged(self, deposit_id: int) -> None:
        for d in self.db.deposits:
            if d["id"] == deposit_id and d["status"] != "credited":
                d["status"] = "flagged"

    async def pending(self) -> list[DepositRow]:
        return [self._row(d) for d in self.db.deposits if d["status"] in ("detected", "confirmed")]

    async def stale_pending(self, older_than: datetime) -> list[DepositRow]:
        return [
            self._row(d)
            for d in self.db.deposits
            if d["status"] in ("detected", "confirmed")
            and d.get("detected_at") is not None
            and d["detected_at"] < older_than
        ]

    async def list_for_user(self, user_id: int, limit: int) -> list[TxView]:
        return [
            TxView(
                id=d["id"],
                kind="deposit",
                amount=d["amount"],
                fee=None,
                status=d["status"],
                confirmations=d["confirmations"],
                confirmations_required=None,
                address=None,
                tx_hash=d["tx_hash"],
                created_at=self.clock.now(),
            )
            for d in self.db.deposits
            if d["user_id"] == user_id
        ][:limit]


class FakeWithdrawalRepo:
    def __init__(self, db: FakeDB, clock: FakeClock) -> None:
        self.db = db
        self.clock = clock

    def _row(self, w: dict[str, Any]) -> WithdrawalRow:
        return WithdrawalRow(
            id=w["id"],
            user_id=w["user_id"],
            to_address=w["to_address"],
            amount=w["amount"],
            fee=w["fee"],
            status=WithdrawalStatus(w["status"]),
            tx_hash=w["tx_hash"],
            idempotency_key=w["idempotency_key"],
            created_at=w.get("created_at"),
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
        for w in self.db.withdrawals.values():
            if w["idempotency_key"] == idempotency_key:
                return self._row(w), False
        wid = self.db.next_withdrawal
        self.db.next_withdrawal += 1
        w = {
            "id": wid,
            "user_id": user_id,
            "to_address": to_address,
            "amount": amount,
            "fee": fee,
            "status": status.value,
            "tx_hash": None,
            "idempotency_key": idempotency_key,
            "created_at": self.clock.now(),
        }
        self.db.withdrawals[wid] = w
        return self._row(w), True

    async def get(self, withdrawal_id: int) -> WithdrawalRow | None:
        w = self.db.withdrawals.get(withdrawal_id)
        return self._row(w) if w else None

    async def set_status(
        self, withdrawal_id: int, status: WithdrawalStatus, tx_hash: str | None = None
    ) -> None:
        w = self.db.withdrawals[withdrawal_id]
        w["status"] = status.value
        if tx_hash:
            w["tx_hash"] = tx_hash

    async def _by(self, *st: WithdrawalStatus) -> list[WithdrawalRow]:
        vals = {s.value for s in st}
        return [self._row(w) for w in self.db.withdrawals.values() if w["status"] in vals]

    async def approved(self) -> list[WithdrawalRow]:
        return await self._by(WithdrawalStatus.RESERVED, WithdrawalStatus.APPROVED)

    async def in_review(self) -> list[WithdrawalRow]:
        return await self._by(WithdrawalStatus.REVIEW)

    async def in_flight(self) -> list[WithdrawalRow]:
        return await self._by(WithdrawalStatus.BROADCAST)

    async def list_for_user(self, user_id: int, limit: int) -> list[TxView]:
        return [
            TxView(
                id=w["id"],
                kind="withdrawal",
                amount=w["amount"],
                fee=w["fee"],
                status=w["status"],
                confirmations=None,
                confirmations_required=None,
                address=w["to_address"],
                tx_hash=w["tx_hash"],
                created_at=w["created_at"],
            )
            for w in self.db.withdrawals.values()
            if w["user_id"] == user_id
        ][:limit]

    async def daily_total(self, since: datetime, currency: Currency) -> Money:
        total = Money.zero(currency)
        for w in self.db.withdrawals.values():
            if w["status"] not in ("failed", "refunded"):
                total = total + w["amount"]
        return total

    async def recent_velocity(
        self, user_id: int, since: datetime, currency: Currency
    ) -> WithdrawalVelocity:
        count = 0
        total = Money.zero(currency)
        for w in self.db.withdrawals.values():
            if w["user_id"] != user_id or w["status"] in ("failed", "refunded"):
                continue
            created = w.get("created_at")
            if created is not None and created < since:
                continue
            count += 1
            total = total + w["amount"]
        return WithdrawalVelocity(count=count, total=total)


class FakeOutboxRepo:
    def __init__(self, db: FakeDB) -> None:
        self.db = db

    async def enqueue(self, event_type: str, payload: dict[str, Any]) -> None:
        self.db.outbox.append(
            {
                "id": self.db.next_outbox,
                "event_type": event_type,
                "payload": payload,
                "status": "pending",
                "attempts": 0,
            }
        )
        self.db.next_outbox += 1

    async def pending(self, limit: int) -> list[dict[str, Any]]:
        return [e for e in self.db.outbox if e["status"] == "pending"][:limit]

    async def mark_sent(self, event_id: int) -> None:
        for e in self.db.outbox:
            if e["id"] == event_id:
                e["status"] = "sent"

    async def mark_failed(self, event_id: int) -> None:
        for e in self.db.outbox:
            if e["id"] == event_id:
                e["attempts"] += 1


class FakeRGRepo:
    def __init__(self, db: FakeDB) -> None:
        self.db = db

    async def get_limits(self, user_id: int) -> RGLimits:
        return self.db.rg.get(user_id, RGLimits())

    async def set_limits(self, user_id: int, limits: RGLimits) -> None:
        self.db.rg[user_id] = limits

    async def self_exclude(self, user_id: int, until: datetime) -> None:
        cur = self.db.rg.get(user_id, RGLimits())
        self.db.rg[user_id] = RGLimits(
            deposit_daily=cur.deposit_daily,
            loss_daily=cur.loss_daily,
            wager_daily=cur.wager_daily,
            session_minutes=cur.session_minutes,
            self_excluded_until=until,
        )


class FakeAuditRepo:
    def __init__(self, db: FakeDB) -> None:
        self.db = db

    async def record(
        self, actor: str, action: str, entity: str, entity_id: str, data: dict[str, Any]
    ) -> None:
        self.db.audit.append(
            {
                "actor": actor,
                "action": action,
                "entity": entity,
                "entity_id": entity_id,
                "data": data,
            }
        )


class FakeStatsRepo:
    def __init__(self, db: FakeDB) -> None:
        self.db = db

    async def leaderboard(self, window: str, metric: str, limit: int) -> list[LeaderboardEntry]:
        agg: dict[int, dict[str, Money]] = {}
        for r in self.db.rounds.values():
            a = agg.setdefault(
                r["user_id"], {"w": Money.zero(Currency.USDT), "p": Money.zero(Currency.USDT)}
            )
            a["w"] = a["w"] + r["bet_amount"]
            a["p"] = a["p"] + (r["payout"] - r["bet_amount"])
        ranked = sorted(
            agg.items(),
            key=lambda kv: kv[1]["p" if metric == "profit" else "w"].amount,
            reverse=True,
        )
        out = []
        for i, (uid, a) in enumerate(ranked[:limit]):
            user = self.db.users.get(uid)
            out.append(
                LeaderboardEntry(
                    rank=i + 1,
                    username=(user.username if user else f"user{uid}") or f"user{uid}",
                    wagered=a["w"],
                    profit=a["p"],
                )
            )
        return out

    async def house_pnl(self, currency: Currency) -> dict[str, Money]:
        house = project_balance(self.db.entries, AccountRef.system(AccountType.HOUSE), currency)
        fees = project_balance(self.db.entries, AccountRef.system(AccountType.FEES), currency)
        return {"ggr": house, "fees": fees, "total": house + fees}


class FakeUnitOfWork:
    def __init__(self, db: FakeDB, clock: FakeClock) -> None:
        self.users = FakeUserRepo(db, clock)
        self.ledger = FakeLedgerRepo(db, clock)
        self.fairness = FakeFairnessRepo(db)
        self.rounds = FakeRoundRepo(db, clock)
        self.crash = FakeCrashRepo(db, clock)
        self.deposits = FakeDepositRepo(db, clock)
        self.withdrawals = FakeWithdrawalRepo(db, clock)
        self.withdrawal_addresses = FakeWithdrawalAddressRepo(db)
        self.outbox = FakeOutboxRepo(db)
        self.rg = FakeRGRepo(db)
        self.audit = FakeAuditRepo(db)
        self.stats = FakeStatsRepo(db)

    async def __aenter__(self) -> UnitOfWork:
        return self  # type: ignore[return-value]

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        return None

    async def commit(self) -> None:
        return None

    async def rollback(self) -> None:
        return None


class FakeUoWFactory:
    def __init__(self, db: FakeDB, clock: FakeClock) -> None:
        self._db = db
        self._clock = clock

    def __call__(self) -> UnitOfWork:
        return FakeUnitOfWork(self._db, self._clock)  # type: ignore[return-value]

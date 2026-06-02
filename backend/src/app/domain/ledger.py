"""Double-entry ledger — the heart of the money system.

Design (the part a reviewer reads first):

* **Balances are derived, never mutated.** A balance is ``SUM(amount)`` over an
  account's immutable entries. We never ``UPDATE balance``.
* **Every transaction is self-balancing:** its entries sum to *exactly zero* per
  currency. Money is conserved inside the ledger — it only moves between accounts.
  External movement (chain deposits/withdrawals) flows through the ``HOT_WALLET``
  *settlement* account, whose ledger balance is the **negative** of on-chain
  custody. Hence ``Σ(all account balances) == 0`` always, and on-chain custody
  ``== -balance(HOT_WALLET) == Σ(user + escrow + house + fees + bonus)`` — the
  reconciliation identity (Phase 8).
* **Accounting rules live in one place** — the ``build_*`` helpers below — so the
  zero-sum invariant is constructed correctly and asserted in
  :meth:`LedgerTransaction.__post_init__`.

Sign conventions (all amounts signed; a positive entry credits the account):

==============  =====================================================
Account         Meaning of a positive balance
==============  =====================================================
USER            spendable funds we owe the user
ESCROW          stakes / withdrawals temporarily locked
HOUSE           realised gaming P&L (GGR) — house's net winnings
FEES            non-gaming revenue (withdrawal fees)
BONUS           promotional funds the house has committed (goes negative)
HOT_WALLET      settlement/contra account: -1 × on-chain custody
==============  =====================================================

So **GGR = balance(HOUSE)** and total platform revenue = ``HOUSE + FEES``.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from decimal import Decimal
from enum import Enum
from typing import Any

from app.domain.errors import LedgerNotBalanced
from app.domain.money import Currency, Money


class AccountType(str, Enum):
    USER = "user"
    HOUSE = "house"
    HOT_WALLET = "hot_wallet"
    FEES = "fees"
    BONUS = "bonus"
    ESCROW = "escrow"


class TransactionType(str, Enum):
    DEPOSIT = "deposit"
    WITHDRAWAL = "withdrawal"
    BET = "bet"
    PAYOUT = "payout"
    BONUS = "bonus"
    REFUND = "refund"
    ADJUSTMENT = "adjustment"
    FEE = "fee"


@dataclass(frozen=True, slots=True)
class AccountRef:
    """Logical account identity, independent of any database row id.

    System accounts (house, fees, escrow, hot_wallet, bonus) are singletons per
    currency and carry ``owner_id=None``. USER accounts are keyed by user id.
    The currency lives on the :class:`Money` of each entry.
    """

    type: AccountType
    owner_id: int | None = None

    @classmethod
    def user(cls, user_id: int) -> AccountRef:
        return cls(AccountType.USER, user_id)

    @classmethod
    def system(cls, type_: AccountType) -> AccountRef:
        return cls(type_, None)


# Singleton system-account refs.
HOUSE = AccountRef.system(AccountType.HOUSE)
FEES = AccountRef.system(AccountType.FEES)
ESCROW = AccountRef.system(AccountType.ESCROW)
HOT_WALLET = AccountRef.system(AccountType.HOT_WALLET)
BONUS = AccountRef.system(AccountType.BONUS)


@dataclass(frozen=True, slots=True)
class Entry:
    """A single signed posting against one account. Append-only; never mutated."""

    account: AccountRef
    amount: Money


@dataclass(frozen=True, slots=True)
class LedgerTransaction:
    """A balanced set of entries posted atomically under one idempotency key."""

    type: TransactionType
    idempotency_key: str
    entries: tuple[Entry, ...]
    reference: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    def __post_init__(self) -> None:
        if len(self.entries) < 2:
            raise LedgerNotBalanced("A transaction needs at least two entries")
        self._assert_balanced()

    def _assert_balanced(self) -> None:
        sums: dict[Currency, Money] = {}
        for e in self.entries:
            cur = e.amount.currency
            sums[cur] = sums.get(cur, Money.zero(cur)) + e.amount
        for cur, total in sums.items():
            if not total.to_ledger().is_zero:
                raise LedgerNotBalanced(
                    f"Entries for {cur.value} sum to {total} (must be zero) "
                    f"in {self.type.value} txn {self.idempotency_key!r}"
                )

    @property
    def currency(self) -> Currency:
        return self.entries[0].amount.currency


def project_balance(entries: list[Entry], account: AccountRef, currency: Currency) -> Money:
    """Project an account's balance by summing its entries (the canonical read)."""
    total = Money.zero(currency)
    for e in entries:
        if e.account == account and e.amount.currency is currency:
            total = total + e.amount
    return total


def project_all(entries: list[Entry]) -> dict[tuple[AccountRef, Currency], Money]:
    """Project balances for every (account, currency) seen in ``entries``."""
    out: dict[tuple[AccountRef, Currency], Money] = defaultdict(lambda: Money.zero(Currency.USDT))
    for e in entries:
        key = (e.account, e.amount.currency)
        if key not in out:
            out[key] = Money.zero(e.amount.currency)
        out[key] = out[key] + e.amount
    return dict(out)


# ---------------------------------------------------------------------------
# Balanced-transaction builders — the single place accounting rules are encoded.
# Every builder produces a transaction whose entries provably sum to zero.
# ---------------------------------------------------------------------------
def _q(m: Money) -> Money:
    return m.to_ledger()


def build_signup_bonus(user_id: int, amount: Money, idempotency_key: str) -> LedgerTransaction:
    amount = _q(amount)
    return LedgerTransaction(
        type=TransactionType.BONUS,
        idempotency_key=idempotency_key,
        reference=f"signup-bonus:{user_id}",
        entries=(
            Entry(BONUS, -amount),
            Entry(AccountRef.user(user_id), amount),
        ),
        metadata={"kind": "signup_bonus"},
    )


def build_deposit(
    user_id: int, amount: Money, idempotency_key: str, *, tx_hash: str | None = None
) -> LedgerTransaction:
    """Credit a user for funds received on-chain (custody mirror = HOT_WALLET)."""
    amount = _q(amount)
    return LedgerTransaction(
        type=TransactionType.DEPOSIT,
        idempotency_key=idempotency_key,
        reference=tx_hash,
        entries=(
            Entry(HOT_WALLET, -amount),
            Entry(AccountRef.user(user_id), amount),
        ),
        metadata={"tx_hash": tx_hash} if tx_hash else {},
    )


def build_bet(
    user_id: int, stake: Money, idempotency_key: str, *, reference: str
) -> LedgerTransaction:
    """Lock a stake: debit the user, credit escrow."""
    stake = _q(stake)
    return LedgerTransaction(
        type=TransactionType.BET,
        idempotency_key=idempotency_key,
        reference=reference,
        entries=(
            Entry(AccountRef.user(user_id), -stake),
            Entry(ESCROW, stake),
        ),
        metadata={"stake": str(stake.amount)},
    )


def build_settle(
    user_id: int,
    stake: Money,
    payout: Money,
    idempotency_key: str,
    *,
    reference: str,
) -> LedgerTransaction:
    """Settle a round: release the escrowed stake and pay out the gross ``payout``.

    The house funds (or absorbs) the difference ``payout - stake``:

    * win  (payout > stake): HOUSE pays the net profit.
    * loss (payout == 0):    HOUSE keeps the whole stake.
    * push (payout == stake):HOUSE delta is zero.
    """
    stake = _q(stake)
    payout = _q(payout)
    user_ref = AccountRef.user(user_id)
    house_delta = stake - payout  # positive when the house profits
    entries: list[Entry] = [Entry(ESCROW, -stake)]
    if payout.is_positive:
        entries.append(Entry(user_ref, payout))
    if not house_delta.is_zero:
        entries.append(Entry(HOUSE, house_delta))
    # Guarantee at least two entries even on a pure push (payout == stake).
    if len(entries) < 2:
        entries.append(Entry(user_ref, payout))
    return LedgerTransaction(
        type=TransactionType.PAYOUT,
        idempotency_key=idempotency_key,
        reference=reference,
        entries=tuple(entries),
        metadata={"stake": str(stake.amount), "payout": str(payout.amount)},
    )


def build_refund(
    user_id: int, stake: Money, idempotency_key: str, *, reference: str
) -> LedgerTransaction:
    """Reverse an escrowed stake back to the user (canceled round)."""
    stake = _q(stake)
    return LedgerTransaction(
        type=TransactionType.REFUND,
        idempotency_key=idempotency_key,
        reference=reference,
        entries=(
            Entry(ESCROW, -stake),
            Entry(AccountRef.user(user_id), stake),
        ),
    )


def build_withdrawal_reserve(
    user_id: int, amount: Money, idempotency_key: str, *, reference: str
) -> LedgerTransaction:
    """Reserve a withdrawal: debit the user, lock the funds in escrow."""
    amount = _q(amount)
    return LedgerTransaction(
        type=TransactionType.WITHDRAWAL,
        idempotency_key=idempotency_key,
        reference=reference,
        entries=(
            Entry(AccountRef.user(user_id), -amount),
            Entry(ESCROW, amount),
        ),
        metadata={"stage": "reserve"},
    )


def build_withdrawal_finalize(
    amount: Money, fee: Money, idempotency_key: str, *, reference: str
) -> LedgerTransaction:
    """Finalise a withdrawal: release escrow, send ``amount - fee`` on-chain,
    keep ``fee`` as house (FEES) revenue."""
    amount = _q(amount)
    fee = _q(fee)
    sent = amount - fee
    return LedgerTransaction(
        type=TransactionType.WITHDRAWAL,
        idempotency_key=idempotency_key,
        reference=reference,
        entries=(
            Entry(ESCROW, -amount),
            Entry(HOT_WALLET, sent),
            Entry(FEES, fee),
        ),
        metadata={"stage": "finalize", "fee": str(fee.amount)},
    )


def build_withdrawal_refund(
    user_id: int, amount: Money, idempotency_key: str, *, reference: str
) -> LedgerTransaction:
    """Refund a failed withdrawal: release escrow back to the user."""
    amount = _q(amount)
    return LedgerTransaction(
        type=TransactionType.REFUND,
        idempotency_key=idempotency_key,
        reference=reference,
        entries=(
            Entry(ESCROW, -amount),
            Entry(AccountRef.user(user_id), amount),
        ),
        metadata={"stage": "refund_withdrawal"},
    )


def build_adjustment(
    debit: AccountRef, credit: AccountRef, amount: Money, idempotency_key: str, *, reason: str
) -> LedgerTransaction:
    """Operator correction: move ``amount`` from ``debit`` to ``credit``."""
    amount = _q(amount)
    return LedgerTransaction(
        type=TransactionType.ADJUSTMENT,
        idempotency_key=idempotency_key,
        reference=reason,
        entries=(Entry(debit, -amount), Entry(credit, amount)),
        metadata={"reason": reason},
    )


def total_supply(entries: list[Entry], currency: Currency) -> Money:
    """Sum of *all* entries — must always be exactly zero (global invariant)."""
    total = Money.zero(currency)
    for e in entries:
        if e.amount.currency is currency:
            total = total + e.amount
    return total


def assert_conserved(entries: list[Entry], currency: Currency = Currency.USDT) -> None:
    """Raise if the global ledger is not conserved (Σ all entries != 0)."""
    if not total_supply(entries, currency).to_ledger().is_zero:
        raise LedgerNotBalanced(
            f"Global ledger not conserved for {currency.value}: "
            f"{total_supply(entries, currency)}"
        )


# Re-export the storage scale for infra mapping convenience.
LEDGER_NUMERIC: tuple[int, int] = (38, 18)
_ = Decimal  # keep the import meaningful for type-checkers reading constants

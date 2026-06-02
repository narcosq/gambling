"""Tests for the double-entry ledger: zero-sum invariant, balance projection."""

from __future__ import annotations

from decimal import Decimal

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.domain import ledger as L
from app.domain.errors import LedgerNotBalanced
from app.domain.ledger import (
    BONUS,
    ESCROW,
    HOUSE,
    AccountRef,
    Entry,
    LedgerTransaction,
    TransactionType,
    assert_conserved,
    project_balance,
)
from app.domain.money import Currency, Money

USDT = Currency.USDT


def usd(x: str | int) -> Money:
    return Money.of(x, USDT)


def test_unbalanced_transaction_rejected() -> None:
    with pytest.raises(LedgerNotBalanced):
        LedgerTransaction(
            type=TransactionType.ADJUSTMENT,
            idempotency_key="bad",
            entries=(Entry(HOUSE, usd("1")), Entry(ESCROW, usd("2"))),
        )


def test_single_entry_rejected() -> None:
    with pytest.raises(LedgerNotBalanced):
        LedgerTransaction(
            type=TransactionType.ADJUSTMENT,
            idempotency_key="solo",
            entries=(Entry(HOUSE, usd("0")),),
        )


def test_all_builders_balance() -> None:
    builders = [
        L.build_signup_bonus(1, usd("25"), "b1"),
        L.build_deposit(1, usd("500"), "d1", tx_hash="0xabc"),
        L.build_bet(1, usd("10"), "bet1", reference="dice:1"),
        L.build_settle(1, usd("10"), usd("19.8"), "s1", reference="dice:1"),
        L.build_settle(1, usd("10"), usd("0"), "s2", reference="dice:2"),  # loss
        L.build_settle(1, usd("10"), usd("10"), "s3", reference="dice:3"),  # push
        L.build_refund(1, usd("10"), "r1", reference="crash:1"),
        L.build_withdrawal_reserve(1, usd("100"), "w1", reference="wd:1"),
        L.build_withdrawal_finalize(usd("100"), usd("1"), "w1f", reference="wd:1"),
        L.build_withdrawal_refund(1, usd("100"), "w1r", reference="wd:1"),
        L.build_adjustment(HOUSE, BONUS, usd("5"), "adj1", reason="promo top-up"),
    ]
    for txn in builders:
        total = sum((e.amount for e in txn.entries), Money.zero(USDT))
        assert total.to_ledger().is_zero, f"{txn.type} not balanced: {total}"


def test_win_funds_come_from_house() -> None:
    txn = L.build_settle(1, usd("10"), usd("19.8"), "s1", reference="dice:1")

    def bal(ref: AccountRef) -> Money:
        return project_balance(list(txn.entries), ref, USDT)

    assert bal(AccountRef.user(1)) == usd("19.8")
    assert bal(ESCROW) == usd("-10")
    assert bal(HOUSE) == usd("-9.8")  # house paid the net profit


def test_loss_goes_to_house_as_ggr() -> None:
    txn = L.build_settle(1, usd("10"), usd("0"), "s2", reference="dice:2")
    assert project_balance(list(txn.entries), HOUSE, USDT) == usd("10")  # GGR += stake


def test_balance_projection_over_history() -> None:
    entries: list[Entry] = []
    for txn in (
        L.build_deposit(1, usd("500"), "d1"),
        L.build_bet(1, usd("100"), "bet1", reference="x"),
        L.build_settle(1, usd("100"), usd("250"), "s1", reference="x"),
    ):
        entries.extend(txn.entries)
    # user: +500 -100 +250 = 650
    assert project_balance(entries, AccountRef.user(1), USDT) == usd("650")
    # global ledger always conserved
    assert_conserved(entries, USDT)


@given(
    st.lists(
        st.tuples(
            st.integers(min_value=1, max_value=5),
            st.decimals(min_value=Decimal("0.01"), max_value=Decimal("1000"), places=2),
        ),
        min_size=0,
        max_size=40,
    )
)
def test_random_balanced_history_stays_conserved(ops: list[tuple[int, Decimal]]) -> None:
    entries: list[Entry] = []
    for i, (uid, amt) in enumerate(ops):
        txn = L.build_deposit(uid, usd(str(amt)), f"d{i}")
        entries.extend(txn.entries)
    assert_conserved(entries, USDT)
    # hot_wallet contra balance == -(sum of user balances) → reconciliation identity
    user_total = Money.zero(USDT)
    for uid in {u for u, _ in ops}:
        user_total = user_total + project_balance(entries, AccountRef.user(uid), USDT)
    hot = project_balance(entries, L.HOT_WALLET, USDT)
    assert (user_total + hot).to_ledger().is_zero


def test_reconciliation_identity_full_lifecycle() -> None:
    entries: list[Entry] = []
    for txn in (
        L.build_signup_bonus(1, usd("25"), "b1"),
        L.build_deposit(1, usd("500"), "d1"),
        L.build_bet(1, usd("100"), "bet1", reference="x"),
        L.build_settle(1, usd("100"), usd("0"), "s1", reference="x"),
        L.build_withdrawal_reserve(1, usd("50"), "w1", reference="wd"),
        L.build_withdrawal_finalize(usd("50"), usd("1"), "w1f", reference="wd"),
    ):
        entries.extend(txn.entries)
    # Σ(all accounts) == 0 always
    assert_conserved(entries, USDT)
    # on-chain custody == -hot_wallet == Σ(non-hot accounts)
    hot = project_balance(entries, L.HOT_WALLET, USDT)
    non_hot = Money.zero(USDT)
    for ref in (AccountRef.user(1), ESCROW, HOUSE, L.FEES, BONUS):
        non_hot = non_hot + project_balance(entries, ref, USDT)
    assert (hot + non_hot).to_ledger().is_zero

"""Property + unit tests for the Money value object."""

from __future__ import annotations

from decimal import Decimal

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.domain.errors import CurrencyMismatch, InvalidMoney
from app.domain.money import LEDGER_SCALE, Currency, Money

# bounded decimals that fit comfortably in NUMERIC(38, 18)
money_decimals = st.decimals(
    min_value=Decimal("-1e18"),
    max_value=Decimal("1e18"),
    allow_nan=False,
    allow_infinity=False,
    places=18,
)


def m(x: str | int | Decimal) -> Money:
    return Money.of(x, Currency.USDT)


def test_rejects_float() -> None:
    with pytest.raises(InvalidMoney):
        Money.of(0.1, Currency.USDT)  # type: ignore[arg-type]
    with pytest.raises(InvalidMoney):
        Money(Decimal("NaN"), Currency.USDT)
    with pytest.raises(InvalidMoney):
        Money.of(True, Currency.USDT)


def test_construct_from_str_int_decimal() -> None:
    assert m("100.5").amount == Decimal("100.5")
    assert m(100).amount == Decimal(100)
    assert m(Decimal("0.000000000000000001")).amount == Decimal("1e-18")


def test_currency_mismatch() -> None:
    with pytest.raises(CurrencyMismatch):
        _ = Money.of("1", Currency.USDT) + Money.of("1", Currency.TON)
    with pytest.raises(CurrencyMismatch):
        _ = Money.of("1", Currency.USDT) < Money.of("1", Currency.TON)


def test_equality_across_currencies_is_false_not_error() -> None:
    assert Money.of("1", Currency.USDT) != Money.of("1", Currency.TON)
    assert Money.of("1", Currency.USDT) == Money.of("1", Currency.USDT)


@given(money_decimals, money_decimals)
def test_add_commutative(a: Decimal, b: Decimal) -> None:
    assert m(a) + m(b) == m(b) + m(a)


@given(money_decimals, money_decimals, money_decimals)
def test_add_associative(a: Decimal, b: Decimal, c: Decimal) -> None:
    assert (m(a) + m(b)) + m(c) == m(a) + (m(b) + m(c))


@given(money_decimals, money_decimals)
def test_add_sub_roundtrip(a: Decimal, b: Decimal) -> None:
    # no precision loss within the ledger scale
    assert ((m(a) + m(b)) - m(b)).to_ledger() == m(a).to_ledger()


@given(money_decimals)
def test_neg_and_zero(a: Decimal) -> None:
    assert (m(a) + (-m(a))).is_zero
    assert Money.zero(Currency.USDT).is_zero


def test_quantize_half_even() -> None:
    assert m("2.5").quantize(0).amount == Decimal("2")
    assert m("3.5").quantize(0).amount == Decimal("4")
    assert m("0.125").quantize(2).amount == Decimal("0.12")
    assert m("0.135").quantize(2).amount == Decimal("0.14")


def test_ledger_scale_precision() -> None:
    # a 20-integer-digit value with 18 dp survives intact (exceeds default prec 28)
    big = "12345678901234567890.123456789012345678"
    assert m(big).to_ledger().amount == Decimal(big)


def test_scale_multiplier() -> None:
    assert m("10").scale("1.98") == m("19.8")
    assert m("100").scale(Decimal("0.5")) == m("50")


def test_display() -> None:
    assert m("2500").display() == "2500.000000"
    assert str(m("2500")) == "2500.000000 USDT"
    assert Money.of("1.23456789", Currency.TON).display() == "1.234567890"


def test_ledger_scale_constant() -> None:
    assert LEDGER_SCALE == 18

"""``Money`` — the only value object that touches monetary precision.

Golden rules enforced here:

* Money is ``Decimal``, never ``float``. Construction from ``float`` is rejected.
* There is exactly **one** place that knows how to round — :meth:`Money.quantize`,
  which uses ``ROUND_HALF_EVEN`` ("banker's rounding").
* Arithmetic is only allowed between the same currency; mixing raises
  :class:`CurrencyMismatch`.
* Internally we keep full precision; we quantize to the ledger scale
  (18 dp, matching ``NUMERIC(38, 18)``) only when persisting, and to the
  currency display scale only at the presentation edge.

All arithmetic runs inside a local :class:`decimal.Context` with enough precision
(``PRECISION``) to represent ``NUMERIC(38, 18)`` exactly, because Python's default
context precision (28) is too small for a 38-significant-digit value.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_HALF_EVEN, Context, Decimal, InvalidOperation, localcontext
from enum import Enum
from typing import Final, Self

from app.domain.errors import CurrencyMismatch, InvalidMoney

#: Database storage scale — ``NUMERIC(38, 18)``.
LEDGER_SCALE: Final = 18

#: Working precision: 38 total significant digits plus head-room for intermediate
#: products (a payout = stake * multiplier can transiently need more digits).
PRECISION: Final = 60
_CTX: Final = Context(prec=PRECISION, rounding=ROUND_HALF_EVEN)


class Currency(str, Enum):
    """Supported currencies. USDT is the primary balance unit on TON."""

    USDT = "USDT"
    TON = "TON"

    @property
    def display_scale(self) -> int:
        """Decimal places shown to the user (full precision is kept in the ledger)."""
        return {Currency.USDT: 6, Currency.TON: 9}[self]


def _to_decimal(value: str | int | Decimal) -> Decimal:
    """Coerce a *non-float* value to ``Decimal`` or raise :class:`InvalidMoney`.

    ``float`` is rejected on purpose: ``0.1`` is not representable in binary and a
    float touching a balance is, by our golden rules, a defect.
    """
    if isinstance(value, bool):  # bool is an int subclass — disallow it explicitly
        raise InvalidMoney("Money cannot be constructed from bool")
    if isinstance(value, float):
        raise InvalidMoney("Money cannot be constructed from float; use str/int/Decimal")
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise InvalidMoney(f"Money must be finite, got {value!r}")
        return value
    if isinstance(value, str | int):
        try:
            dec = Decimal(value)
        except (InvalidOperation, ValueError) as exc:
            raise InvalidMoney(f"Cannot parse Money from {value!r}") from exc
        if not dec.is_finite():
            raise InvalidMoney(f"Money must be finite, got {value!r}")
        return dec
    raise InvalidMoney(f"Unsupported type for Money: {type(value).__name__}")


@dataclass(frozen=True, slots=True, order=False)
class Money:
    """An immutable amount in a single currency, backed by ``Decimal``."""

    amount: Decimal
    currency: Currency

    def __post_init__(self) -> None:
        # Allow internal construction with a Decimal; normalise anything else.
        if not isinstance(self.amount, Decimal):
            object.__setattr__(self, "amount", _to_decimal(self.amount))  # type: ignore[unreachable]
        elif not self.amount.is_finite():
            raise InvalidMoney(f"Money must be finite, got {self.amount!r}")
        if not isinstance(self.currency, Currency):
            object.__setattr__(self, "currency", Currency(self.currency))  # type: ignore[unreachable]

    # --- constructors -------------------------------------------------------
    @classmethod
    def of(cls, value: str | int | Decimal, currency: Currency) -> Self:
        """Build :class:`Money` from a string/int/Decimal (never float)."""
        return cls(_to_decimal(value), currency)

    @classmethod
    def zero(cls, currency: Currency) -> Self:
        return cls(Decimal(0), currency)

    # --- guards -------------------------------------------------------------
    def _same_currency(self, other: Money) -> None:
        if self.currency is not other.currency:
            raise CurrencyMismatch(
                f"Cannot combine {self.currency.value} with {other.currency.value}"
            )

    # --- arithmetic ---------------------------------------------------------
    def __add__(self, other: Money) -> Money:
        self._same_currency(other)
        with localcontext(_CTX) as ctx:
            return Money(ctx.add(self.amount, other.amount), self.currency)

    def __sub__(self, other: Money) -> Money:
        self._same_currency(other)
        with localcontext(_CTX) as ctx:
            return Money(ctx.subtract(self.amount, other.amount), self.currency)

    def __neg__(self) -> Money:
        # copy_negate / copy_abs do NOT apply the thread-local context rounding,
        # so full precision is preserved (plain ``-x`` would round to prec 28).
        return Money(self.amount.copy_negate(), self.currency)

    def __abs__(self) -> Money:
        return Money(self.amount.copy_abs(), self.currency)

    def scale(self, factor: int | str | Decimal) -> Money:
        """Multiply by a *scalar* (e.g. a payout multiplier). Not money * money."""
        with localcontext(_CTX) as ctx:
            return Money(ctx.multiply(self.amount, _to_decimal(factor)), self.currency)

    def split_ratio(self, factor: int | str | Decimal) -> Money:
        """Alias of :meth:`scale`, reads better for fee/rake computations."""
        return self.scale(factor)

    # --- rounding (the one place that rounds) -------------------------------
    def quantize(self, places: int) -> Money:
        """Round to ``places`` decimal places using ``ROUND_HALF_EVEN``."""
        q = Decimal(1).scaleb(-places)
        with localcontext(_CTX) as ctx:
            return Money(
                self.amount.quantize(q, rounding=ROUND_HALF_EVEN, context=ctx), self.currency
            )

    def to_ledger(self) -> Money:
        """Quantize to the ledger storage scale (18 dp)."""
        return self.quantize(LEDGER_SCALE)

    def round_display(self) -> Money:
        """Quantize to this currency's display scale (for the presentation edge)."""
        return self.quantize(self.currency.display_scale)

    # --- comparisons --------------------------------------------------------
    def __lt__(self, other: Money) -> bool:
        self._same_currency(other)
        return self.amount < other.amount

    def __le__(self, other: Money) -> bool:
        self._same_currency(other)
        return self.amount <= other.amount

    def __gt__(self, other: Money) -> bool:
        self._same_currency(other)
        return self.amount > other.amount

    def __ge__(self, other: Money) -> bool:
        self._same_currency(other)
        return self.amount >= other.amount

    # equality also requires same currency to be meaningful; differing currencies
    # are simply unequal (never raises, so Money is safe in sets/dicts).
    def __eq__(self, other: object) -> bool:
        if not isinstance(other, Money):
            return NotImplemented
        return self.currency is other.currency and self.amount == other.amount

    def __hash__(self) -> int:
        return hash((self.currency, self.amount))

    # --- predicates ---------------------------------------------------------
    @property
    def is_zero(self) -> bool:
        return self.amount == 0

    @property
    def is_positive(self) -> bool:
        return self.amount > 0

    @property
    def is_negative(self) -> bool:
        return self.amount < 0

    # --- rendering ----------------------------------------------------------
    def display(self) -> str:
        """Human string at the currency display scale, e.g. ``'2500.000000'``."""
        return f"{self.round_display().amount:.{self.currency.display_scale}f}"

    def __str__(self) -> str:
        return f"{self.display()} {self.currency.value}"

    def __repr__(self) -> str:
        return f"Money('{self.amount}', {self.currency.value})"

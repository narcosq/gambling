"""Roulette — European single-zero. Pocket = ``uint32 % 37`` (0–36).

Multiple simultaneous bets are supported; each carries its own stake. The outcome
multiplier is reported on the *total* stake: ``Σ winning returns / Σ stakes``.
Standard European payouts give a structural house edge of ``1/37 ≈ 2.70%``
(RTP 97.30%).
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from app.domain.errors import InvalidBet
from app.domain.fairness import SeedPair, byte_stream
from app.domain.games.base import GameOutcome

NAME = "roulette"
EDGE = Decimal("0.027")  # 1/37

REDS = frozenset({1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36})

#: total return multiplier (includes stake back) per bet kind.
PAYOUTS: dict[str, Decimal] = {
    "straight": Decimal(36),
    "red": Decimal(2),
    "black": Decimal(2),
    "even": Decimal(2),
    "odd": Decimal(2),
    "low": Decimal(2),
    "high": Decimal(2),
    "d1": Decimal(3),
    "d2": Decimal(3),
    "d3": Decimal(3),
    "c1": Decimal(3),
    "c2": Decimal(3),
    "c3": Decimal(3),
}


def color_of(pocket: int) -> str:
    if pocket == 0:
        return "green"
    return "red" if pocket in REDS else "black"


def _bet_wins(kind: str, number: int | None, pocket: int) -> bool:
    match kind:
        case "straight":
            return number == pocket
        case "red":
            return color_of(pocket) == "red"
        case "black":
            return color_of(pocket) == "black"
        case "even":
            return pocket != 0 and pocket % 2 == 0
        case "odd":
            return pocket % 2 == 1
        case "low":
            return 1 <= pocket <= 18
        case "high":
            return 19 <= pocket <= 36
        case "d1":
            return 1 <= pocket <= 12
        case "d2":
            return 13 <= pocket <= 24
        case "d3":
            return 25 <= pocket <= 36
        case "c1":
            return pocket != 0 and pocket % 3 == 1
        case "c2":
            return pocket != 0 and pocket % 3 == 2
        case "c3":
            return pocket != 0 and pocket % 3 == 0
        case _:
            return False


@dataclass(frozen=True, slots=True)
class Bet:
    kind: str
    amount: Decimal
    number: int | None = None


@dataclass(frozen=True, slots=True)
class RouletteParams:
    bets: tuple[Bet, ...]

    @property
    def total_stake(self) -> Decimal:
        return sum((b.amount for b in self.bets), Decimal(0))


def _parse(params: dict[str, Any]) -> RouletteParams:
    raw = params.get("bets")
    if not isinstance(raw, list) or not raw:
        raise InvalidBet("roulette requires a non-empty 'bets' list")
    bets: list[Bet] = []
    for item in raw:
        if not isinstance(item, dict):
            raise InvalidBet("each roulette bet must be an object")
        kind = str(item.get("kind", item.get("type", ""))).lower()
        if kind not in PAYOUTS:
            raise InvalidBet(f"unknown roulette bet kind {kind!r}")
        try:
            amount = Decimal(str(item["amount"]))
        except (KeyError, ValueError) as exc:
            raise InvalidBet("roulette bet needs a decimal 'amount'") from exc
        if amount <= 0:
            raise InvalidBet("roulette bet amount must be positive")
        number = None
        if kind == "straight":
            try:
                number = int(item["number"])
            except (KeyError, TypeError, ValueError) as exc:
                raise InvalidBet("straight bet needs an integer 'number'") from exc
            if not (0 <= number <= 36):
                raise InvalidBet("straight number must be in [0, 36]")
        bets.append(Bet(kind=kind, amount=amount, number=number))
    return RouletteParams(bets=tuple(bets))


def _play(p: RouletteParams, seed: SeedPair) -> GameOutcome:
    raw = byte_stream(seed.server_seed_hex, seed.client_seed, seed.nonce, 4)
    pocket = int.from_bytes(raw, "big") % 37
    total_stake = p.total_stake
    total_return = Decimal(0)
    results = []
    for b in p.bets:
        won = _bet_wins(b.kind, b.number, pocket)
        ret = b.amount * PAYOUTS[b.kind] if won else Decimal(0)
        total_return += ret
        results.append({"kind": b.kind, "number": b.number, "amount": str(b.amount), "won": won})
    multiplier = (
        (total_return / total_stake).quantize(Decimal("0.0001")) if total_stake else Decimal(0)
    )
    return GameOutcome(
        multiplier=multiplier,
        won=total_return > total_stake,
        result={
            "pocket": pocket,
            "color": color_of(pocket),
            "bets": results,
            "total_return_multiplier": str(multiplier),
        },
    )


class _Spec:
    name = NAME
    edge = EDGE

    def parse_params(self, params: dict[str, Any]) -> RouletteParams:
        return _parse(params)

    def play(self, params: RouletteParams, seed: SeedPair) -> GameOutcome:
        return _play(params, seed)


SPEC = _Spec()

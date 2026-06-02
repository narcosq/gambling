"""Dice — roll a uniform value in [0, 100); bet over/under a target.

Outcome: ``roll = floats(seed, 1)[0] * 100``. Win chance is the *exact* continuous
probability, so the multiplier matches the published formula precisely.

* over  target ``t``: win iff ``roll > t``; win_prob = ``(100 − t)/100``.
* under target ``t``: win iff ``roll < t``; win_prob = ``t/100``.
* ``multiplier = (1 − edge) / win_prob`` (house edge published below).
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from app.domain.errors import InvalidBet
from app.domain.fairness import SeedPair, floats
from app.domain.games.base import GameOutcome, edge_factor

NAME = "dice"
EDGE = Decimal("0.01")  # 1% house edge → RTP 99%
MIN_TARGET = 2
MAX_TARGET = 98


@dataclass(frozen=True, slots=True)
class DiceParams:
    target: int
    direction: str  # "over" | "under"


def _parse(params: dict[str, Any]) -> DiceParams:
    try:
        target = int(params["target"])
        direction = str(params["direction"]).lower()
    except (KeyError, TypeError, ValueError) as exc:
        raise InvalidBet("dice requires integer 'target' and 'direction'") from exc
    if direction not in ("over", "under"):
        raise InvalidBet("dice direction must be 'over' or 'under'")
    if not (MIN_TARGET <= target <= MAX_TARGET):
        raise InvalidBet(f"dice target must be in [{MIN_TARGET}, {MAX_TARGET}]")
    return DiceParams(target=target, direction=direction)


def win_probability(p: DiceParams) -> Decimal:
    if p.direction == "over":
        return (Decimal(100) - p.target) / Decimal(100)
    return Decimal(p.target) / Decimal(100)


def multiplier(p: DiceParams, edge: Decimal = EDGE) -> Decimal:
    prob = win_probability(p)
    if prob <= 0:
        raise InvalidBet("dice win probability is zero")
    return (edge_factor(edge) / prob).quantize(Decimal("0.0001"))


def _play(p: DiceParams, seed: SeedPair) -> GameOutcome:
    roll_float = floats(seed.server_seed_hex, seed.client_seed, seed.nonce, 1)[0] * 100
    roll = Decimal(repr(roll_float)).quantize(Decimal("0.01"))
    won = roll > p.target if p.direction == "over" else roll < p.target
    mult = multiplier(p) if won else Decimal(0)
    return GameOutcome(
        multiplier=mult,
        won=won,
        result={
            "roll": str(roll),
            "target": p.target,
            "direction": p.direction,
            "win_chance": str((win_probability(p) * 100).quantize(Decimal("0.01"))),
            "multiplier": str(multiplier(p)),
        },
    )


class _Spec:
    name = NAME
    edge = EDGE

    def parse_params(self, params: dict[str, Any]) -> DiceParams:
        return _parse(params)

    def play(self, params: DiceParams, seed: SeedPair) -> GameOutcome:
        return _play(params, seed)


SPEC = _Spec()

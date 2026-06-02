"""Coinflip — heads/tails from the first byte's parity. Payout ≈ 1.98×.

``heads`` iff ``first_byte`` is even. The player picks a side; win pays
``2 × (1 − edge)``.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from app.domain.errors import InvalidBet
from app.domain.fairness import SeedPair, byte_stream
from app.domain.games.base import GameOutcome, edge_factor

NAME = "coinflip"
EDGE = Decimal("0.01")  # → 1.98× on a win


@dataclass(frozen=True, slots=True)
class CoinflipParams:
    side: str  # "heads" | "tails"


def _parse(params: dict[str, Any]) -> CoinflipParams:
    side = str(params.get("side", "heads")).lower()
    if side not in ("heads", "tails"):
        raise InvalidBet("coinflip side must be 'heads' or 'tails'")
    return CoinflipParams(side=side)


def multiplier(edge: Decimal = EDGE) -> Decimal:
    return (Decimal(2) * edge_factor(edge)).quantize(Decimal("0.0001"))


def _play(p: CoinflipParams, seed: SeedPair) -> GameOutcome:
    first = byte_stream(seed.server_seed_hex, seed.client_seed, seed.nonce, 1)[0]
    landed = "heads" if first % 2 == 0 else "tails"
    won = landed == p.side
    return GameOutcome(
        multiplier=multiplier() if won else Decimal(0),
        won=won,
        result={"side": p.side, "landed": landed, "byte": first, "multiplier": str(multiplier())},
    )


class _Spec:
    name = NAME
    edge = EDGE

    def parse_params(self, params: dict[str, Any]) -> CoinflipParams:
        return _parse(params)

    def play(self, params: CoinflipParams, seed: SeedPair) -> GameOutcome:
        return _play(params, seed)


SPEC = _Spec()

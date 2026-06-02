"""Plinko — a ball falls through ``rows`` pegs; each peg sends it left/right.

The path is ``rows`` fair bits from the fairness stream; the landing bucket is the
number of rights (``popcount``). The bucket → multiplier tables below are the
*published* paytables (standard Stake-style tables for 8/12/16 rows plus the 10-row
table used by the AURUM design). The exact RTP of each table is computed in tests
and documented in the README — the path itself is provably fair regardless.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from math import comb
from typing import Any

from app.domain.errors import InvalidBet
from app.domain.fairness import SeedPair, bits
from app.domain.games.base import GameOutcome

NAME = "plinko"

# tables[rows][risk] = list of bucket multipliers (length rows + 1), symmetric.
_RAW: dict[int, dict[str, list[str]]] = {
    8: {
        "low": ["5.6", "2.1", "1.1", "1.0", "0.5", "1.0", "1.1", "2.1", "5.6"],
        "med": ["13", "3", "1.3", "0.7", "0.4", "0.7", "1.3", "3", "13"],
        "high": ["29", "4", "1.5", "0.3", "0.2", "0.3", "1.5", "4", "29"],
    },
    # 10- and 12-row tables are tuned to a fair RTP (≈0.98–0.99); the original
    # design mockup tables were chosen for looks and are not balanced.
    10: {
        "low": ["8.9", "3", "1.4", "1.1", "1.0", "0.5", "1.0", "1.1", "1.4", "3", "8.9"],
        "med": ["28", "7", "2.2", "1.1", "0.6", "0.4", "0.6", "1.1", "2.2", "7", "28"],
        "high": ["85", "12", "3", "0.6", "0.3", "0.2", "0.3", "0.6", "3", "12", "85"],
    },
    12: {
        "low": [
            "18",
            "5",
            "1.7",
            "1.2",
            "1.0",
            "0.9",
            "0.8",
            "0.9",
            "1.0",
            "1.2",
            "1.7",
            "5",
            "18",
        ],
        "med": [
            "44",
            "10",
            "3.2",
            "1.5",
            "1.0",
            "0.72",
            "0.55",
            "0.72",
            "1.0",
            "1.5",
            "3.2",
            "10",
            "44",
        ],
        "high": [
            "130",
            "18",
            "5.5",
            "2.0",
            "0.8",
            "0.4",
            "0.3",
            "0.4",
            "0.8",
            "2.0",
            "5.5",
            "18",
            "130",
        ],
    },
    16: {
        "low": [
            "16",
            "9",
            "2",
            "1.4",
            "1.4",
            "1.2",
            "1.1",
            "1.0",
            "0.5",
            "1.0",
            "1.1",
            "1.2",
            "1.4",
            "1.4",
            "2",
            "9",
            "16",
        ],
        "med": [
            "110",
            "41",
            "10",
            "5",
            "3",
            "1.5",
            "1.0",
            "0.5",
            "0.3",
            "0.5",
            "1.0",
            "1.5",
            "3",
            "5",
            "10",
            "41",
            "110",
        ],
        "high": [
            "1000",
            "130",
            "26",
            "9",
            "4",
            "2",
            "0.2",
            "0.2",
            "0.2",
            "0.2",
            "0.2",
            "2",
            "4",
            "9",
            "26",
            "130",
            "1000",
        ],
    },
}
TABLES: dict[int, dict[str, list[Decimal]]] = {
    rows: {risk: [Decimal(x) for x in vals] for risk, vals in by_risk.items()}
    for rows, by_risk in _RAW.items()
}
RISKS = ("low", "med", "high")


@dataclass(frozen=True, slots=True)
class PlinkoParams:
    rows: int
    risk: str


def _parse(params: dict[str, Any]) -> PlinkoParams:
    try:
        rows = int(params.get("rows", 10))
    except (TypeError, ValueError) as exc:
        raise InvalidBet("plinko 'rows' must be an integer") from exc
    risk = str(params.get("risk", "med")).lower()
    if rows not in TABLES:
        raise InvalidBet(f"plinko rows must be one of {sorted(TABLES)}")
    if risk not in RISKS:
        raise InvalidBet(f"plinko risk must be one of {RISKS}")
    return PlinkoParams(rows=rows, risk=risk)


def rtp(rows: int, risk: str) -> Decimal:
    """Theoretical RTP = Σ binomial(rows, k)/2^rows × multiplier[k]."""
    table = TABLES[rows][risk]
    total = Decimal(0)
    denom = Decimal(2) ** rows
    for k in range(rows + 1):
        total += (Decimal(comb(rows, k)) / denom) * table[k]
    return total


def _play(p: PlinkoParams, seed: SeedPair) -> GameOutcome:
    path = bits(seed.server_seed_hex, seed.client_seed, seed.nonce, p.rows)
    bucket = sum(path)
    mult = TABLES[p.rows][p.risk][bucket]
    return GameOutcome(
        multiplier=mult,
        won=mult >= 1,
        result={
            "rows": p.rows,
            "risk": p.risk,
            "path": path,
            "bucket": bucket,
            "multiplier": str(mult),
        },
    )


class _Spec:
    name = NAME
    edge = Decimal("0")  # edge is encoded in the paytable, not a flat factor

    def parse_params(self, params: dict[str, Any]) -> PlinkoParams:
        return _parse(params)

    def play(self, params: PlinkoParams, seed: SeedPair) -> GameOutcome:
        return _play(params, seed)


SPEC = _Spec()

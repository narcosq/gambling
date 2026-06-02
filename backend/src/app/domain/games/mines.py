"""Mines — a 5×5 grid; pick safe tiles, avoid M mines, cash out anytime.

The mine layout is fixed by the seed at round start (Fisher–Yates shuffle of the
25 tile indices from the fairness float stream; the first ``M`` shuffled indices
are mines). The per-pick multiplier grows as fewer safe tiles remain:

    multiplier(k safe picks) = (1 − edge) · ∏_{i=0}^{k−1} (N − i) / (N − M − i)

with ``N = 25``. The stateful reveal/cashout lives in the use case; this module is
the pure math the use case and the verifier both call.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from app.domain.errors import InvalidBet
from app.domain.fairness import SeedPair, floats
from app.domain.games.base import GameOutcome, edge_factor

NAME = "mines"
EDGE = Decimal("0.01")  # RTP 99%
GRID = 25
MIN_MINES = 1
MAX_MINES = 24


@dataclass(frozen=True, slots=True)
class MinesParams:
    mines: int


def _parse(params: dict[str, Any]) -> MinesParams:
    try:
        mines = int(params["mines"])
    except (KeyError, TypeError, ValueError) as exc:
        raise InvalidBet("mines requires integer 'mines'") from exc
    if not (MIN_MINES <= mines <= MAX_MINES):
        raise InvalidBet(f"mines count must be in [{MIN_MINES}, {MAX_MINES}]")
    return MinesParams(mines=mines)


def mine_positions(seed: SeedPair, mines: int, grid: int = GRID) -> frozenset[int]:
    """Deterministic Fisher–Yates shuffle; the first ``mines`` indices are mines."""
    arr = list(range(grid))
    rng = floats(seed.server_seed_hex, seed.client_seed, seed.nonce, grid - 1)
    # iterate high→low, consuming one float per step
    for step, i in enumerate(range(grid - 1, 0, -1)):
        j = int(rng[step] * (i + 1))
        j = min(j, i)
        arr[i], arr[j] = arr[j], arr[i]
    return frozenset(arr[:mines])


def multiplier_after(picks: int, mines: int, grid: int = GRID, edge: Decimal = EDGE) -> Decimal:
    """Gross multiplier after ``picks`` consecutive safe reveals."""
    safe = grid - mines
    if picks < 0 or picks > safe:
        raise InvalidBet("invalid number of safe picks")
    m = Decimal(1)
    for i in range(picks):
        m *= Decimal(grid - i) / Decimal(safe - i)
    return (m * edge_factor(edge)).quantize(Decimal("0.0001"))


def _play(p: MinesParams, seed: SeedPair) -> GameOutcome:
    """For the verifier: reveal the mine layout (no picks ⇒ multiplier 1.0× base)."""
    mines = sorted(mine_positions(seed, p.mines))
    return GameOutcome(
        multiplier=Decimal(0),
        won=False,
        result={
            "grid": GRID,
            "mines": p.mines,
            "mine_positions": mines,
            "first_pick_multiplier": str(multiplier_after(1, p.mines)),
        },
    )


class _Spec:
    name = NAME
    edge = EDGE

    def parse_params(self, params: dict[str, Any]) -> MinesParams:
        return _parse(params)

    def play(self, params: MinesParams, seed: SeedPair) -> GameOutcome:
        return _play(params, seed)


SPEC = _Spec()

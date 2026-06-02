"""Slots — 3 rows × 5 reels, 20 fixed paylines, weighted reel strips.

Each reel independently picks a stop index on a weighted strip from the fairness
byte stream; the visible window is the three consecutive strip symbols. Wins are
evaluated left-to-right per payline (≥3 matching from reel 1). The bet is spread
across all 20 lines, so the gross multiplier is ``Σ line_payouts / 20``.

The strip weights and paytable are published; the measured RTP (Monte-Carlo, in
tests) is reported in the README.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from app.domain.fairness import SeedPair, byte_stream
from app.domain.games.base import GameOutcome

NAME = "slots"
ROWS = 3
REELS = 5
LINES = 20

SYMBOLS = ("cherry", "lemon", "bell", "star", "gem", "seven")
GLYPHS = {"cherry": "🍒", "lemon": "🍋", "bell": "🔔", "star": "⭐", "gem": "💎", "seven": "7️⃣"}

#: Weighted reel strip (rarer = higher paying). Length 32.
STRIP: tuple[str, ...] = (
    ("cherry",) * 8 + ("lemon",) * 7 + ("bell",) * 6 + ("star",) * 5 + ("gem",) * 4 + ("seven",) * 2
)

#: paytable[symbol] = (pay3, pay4, pay5) per-line multipliers.
#: Tuned against the strip weights to a measured RTP ≈ 0.97 (see tests/README).
PAYTABLE: dict[str, tuple[int, int, int]] = {
    "cherry": (8, 18, 35),
    "lemon": (12, 30, 58),
    "bell": (18, 46, 96),
    "star": (38, 96, 235),
    "gem": (76, 235, 560),
    "seven": (190, 580, 1800),
}

#: 20 paylines, each a row index (0..2) per reel.
PAYLINES: tuple[tuple[int, int, int, int, int], ...] = (
    (1, 1, 1, 1, 1),
    (0, 0, 0, 0, 0),
    (2, 2, 2, 2, 2),
    (0, 1, 2, 1, 0),
    (2, 1, 0, 1, 2),
    (0, 0, 1, 0, 0),
    (2, 2, 1, 2, 2),
    (1, 2, 2, 2, 1),
    (1, 0, 0, 0, 1),
    (0, 1, 1, 1, 0),
    (2, 1, 1, 1, 2),
    (1, 1, 0, 1, 1),
    (1, 1, 2, 1, 1),
    (0, 1, 0, 1, 0),
    (2, 1, 2, 1, 2),
    (1, 0, 1, 0, 1),
    (1, 2, 1, 2, 1),
    (0, 0, 2, 0, 0),
    (2, 2, 0, 2, 2),
    (0, 2, 0, 2, 0),
)


@dataclass(frozen=True, slots=True)
class SlotsParams:
    """Slots has no player choices beyond the stake."""


def _parse(_: dict[str, Any]) -> SlotsParams:
    return SlotsParams()


def spin_grid(seed: SeedPair) -> list[list[str]]:
    """Return the 3×5 grid as ``grid[reel][row]``."""
    raw = byte_stream(seed.server_seed_hex, seed.client_seed, seed.nonce, REELS * 4)
    grid: list[list[str]] = []
    n = len(STRIP)
    for r in range(REELS):
        stop = int.from_bytes(raw[r * 4 : r * 4 + 4], "big") % n
        grid.append([STRIP[(stop + row) % n] for row in range(ROWS)])
    return grid


def _line_payout(grid: list[list[str]], line: tuple[int, ...]) -> tuple[int, str, int]:
    """Return (payout_units, symbol, run_length) for one payline."""
    symbols = [grid[reel][line[reel]] for reel in range(REELS)]
    first = symbols[0]
    run = 1
    for s in symbols[1:]:
        if s == first:
            run += 1
        else:
            break
    if run >= 3:
        return PAYTABLE[first][run - 3], first, run
    return 0, first, run


def _play(_: SlotsParams, seed: SeedPair) -> GameOutcome:
    grid = spin_grid(seed)
    total_units = 0
    wins = []
    for idx, line in enumerate(PAYLINES):
        units, sym, run = _line_payout(grid, line)
        if units > 0:
            total_units += units
            wins.append({"line": idx, "symbol": sym, "count": run, "units": units})
    multiplier = (Decimal(total_units) / Decimal(LINES)).quantize(Decimal("0.0001"))
    return GameOutcome(
        multiplier=multiplier,
        won=multiplier >= 1,
        result={
            "grid": grid,
            "glyphs": [[GLYPHS[s] for s in col] for col in grid],
            "win_lines": wins,
            "multiplier": str(multiplier),
        },
    )


class _Spec:
    name = NAME
    edge = Decimal("0")  # encoded in strip weights + paytable

    def parse_params(self, params: dict[str, Any]) -> SlotsParams:
        return _parse(params)

    def play(self, params: SlotsParams, seed: SeedPair) -> GameOutcome:
        return _play(params, seed)


SPEC = _Spec()

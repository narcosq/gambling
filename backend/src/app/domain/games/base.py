"""Shared types for game outcome mapping."""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any, Protocol

from app.domain.fairness import SeedPair


@dataclass(frozen=True, slots=True)
class GameOutcome:
    """The pure result of a round: a gross payout multiplier plus display data.

    ``multiplier`` is the *gross* return on stake — payout = stake × multiplier.
    A loss has ``multiplier == 0`` and ``won is False``. The application layer
    turns this into balanced ledger entries; nothing here touches :class:`Money`.
    """

    multiplier: Decimal
    won: bool
    result: dict[str, Any] = field(default_factory=dict)

    @property
    def is_win(self) -> bool:
        return self.won and self.multiplier > 0


class GameSpec(Protocol):
    """Uniform interface every verifiable game implements."""

    name: str
    edge: Decimal

    def parse_params(self, params: dict[str, Any]) -> Any:
        """Validate a raw params dict into a typed params object (raises InvalidBet)."""
        ...

    def play(self, params: Any, seed: SeedPair) -> GameOutcome:
        """Deterministically compute the outcome for ``seed`` and ``params``."""
        ...


def edge_factor(edge: Decimal | str) -> Decimal:
    """``1 - edge`` as a Decimal (the RTP multiplier applied to fair odds)."""
    return Decimal(1) - Decimal(edge)

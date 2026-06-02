"""Provably-fair game math. Each game maps a seed pair → a deterministic outcome.

Every game module exposes a uniform :class:`~app.domain.games.base.GameSpec` so the
generic ``/api/fairness/verify`` endpoint can recompute any outcome from revealed
seeds, and known-answer test vectors (shared with the frontend) pin the mapping.
"""

from __future__ import annotations

from app.domain.games import coinflip, crash, dice, mines, plinko, roulette, slots
from app.domain.games.base import GameOutcome, GameSpec

#: Registry of single-shot / verifiable games (crash is engine-driven; see below).
REGISTRY: dict[str, GameSpec] = {
    spec.name: spec
    for spec in (
        dice.SPEC,
        coinflip.SPEC,
        mines.SPEC,
        plinko.SPEC,
        roulette.SPEC,
        slots.SPEC,
    )
}


#: Every playable game name, including the engine-driven crash game. Operator
#: kill-switch toggles validate against this set.
KNOWN_GAMES: frozenset[str] = frozenset(REGISTRY) | {"crash"}


def get_spec(game: str) -> GameSpec:
    from app.domain.errors import InvalidBet

    spec = REGISTRY.get(game)
    if spec is None and game == "crash":
        # Crash is verifiable too, but via the seed-chain rather than a stake bet.
        return crash.SPEC
    if spec is None:
        raise InvalidBet(f"Unknown game {game!r}")
    return spec


__all__ = [
    "KNOWN_GAMES",
    "REGISTRY",
    "GameOutcome",
    "GameSpec",
    "coinflip",
    "crash",
    "dice",
    "get_spec",
    "mines",
    "plinko",
    "roulette",
    "slots",
]

"""Crash — the realtime multiplayer showpiece (engine in the application layer).

The crash point of a round is derived from that round's revealed server seed via
:func:`app.domain.fairness.crash_point`. This module exposes the pure math plus a
:class:`~app.domain.games.base.GameSpec` so the ``/verify`` endpoint can recompute
any past round's crash point from its revealed seed, and a seed-chain helper for
tamper-evident round history.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from app.domain.errors import InvalidBet
from app.domain.fairness import SeedPair, crash_point, seed_commitment
from app.domain.games.base import GameOutcome

NAME = "crash"
EDGE = Decimal("0.01")  # structural 1% edge: P(crash ≥ k) = 99/(100k − 1)


@dataclass(frozen=True, slots=True)
class CrashVerifyParams:
    round_id: int | str


def _parse(params: dict[str, Any]) -> CrashVerifyParams:
    rid = params.get("round_id")
    if rid is None:
        raise InvalidBet("crash verify requires 'round_id'")
    return CrashVerifyParams(round_id=rid)


def compute_crash_point(server_seed_hex: str, round_id: int | str) -> Decimal:
    return Decimal(crash_point(server_seed_hex, round_id))


def chain_next_hash(prev_server_seed_hex: str) -> str:
    """The next round commits to ``sha256(prev_server_seed)`` — a verifiable chain
    so the entire round history is auditable backwards from any revealed seed."""
    return hashlib.sha256(prev_server_seed_hex.encode("utf-8")).hexdigest()


def payout_multiplier(crash_at: Decimal, cashout_at: Decimal) -> Decimal:
    """Player return: ``cashout_at`` if they cashed out before the crash, else 0."""
    return cashout_at if cashout_at <= crash_at else Decimal(0)


def _play(p: CrashVerifyParams, seed: SeedPair) -> GameOutcome:
    cp = compute_crash_point(seed.server_seed_hex, p.round_id)
    return GameOutcome(
        multiplier=cp,
        won=cp > 1,
        result={
            "round_id": p.round_id,
            "crash_point": str(cp),
            "server_seed_hash": seed_commitment(seed.server_seed_hex),
        },
    )


class _Spec:
    name = NAME
    edge = EDGE

    def parse_params(self, params: dict[str, Any]) -> CrashVerifyParams:
        return _parse(params)

    def play(self, params: CrashVerifyParams, seed: SeedPair) -> GameOutcome:
        return _play(params, seed)


SPEC = _Spec()

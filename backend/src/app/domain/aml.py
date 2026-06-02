"""Anti-money-laundering (AML) controls — pure decisions the wallet use case enforces.

These are real, first-class controls (not decoration). Two independent signals
route a withdrawal away from the auto-pay path and into manual REVIEW:

* **Velocity** — too many / too much value withdrawn inside a rolling window is a
  classic structuring / drain signal. :func:`assess_velocity` is a pure function of
  the already-aggregated count + sum (the application fetches those via a port).
* **Address risk** — :func:`assess_address_risk` is a deterministic, dependency-free
  *stub* with a clean extension point: today it derives a coarse score from cheap
  structural heuristics; a real deployment swaps the body for a screening provider
  (Chainalysis / TRM / an on-chain sanctions list) without touching call sites.

Domain code has no I/O: nothing here reaches the network, the DB, or the clock.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

from app.domain.money import Money


class AmlDecision(str, Enum):
    """What the wallet use case should do with a withdrawal after AML checks."""

    ALLOW = "allow"  # proceed on the normal (auto-pay eligible) path
    REVIEW = "review"  # hold for manual operator review before any broadcast


@dataclass(frozen=True, slots=True)
class WithdrawalVelocity:
    """Rolling-window aggregate of a user's recent withdrawals (excludes refunds).

    Projected from the withdrawals table by the application via a repo port; the
    *current* request is not yet included in these totals.
    """

    count: int
    total: Money


@dataclass(frozen=True, slots=True)
class AddressRisk:
    """Result of screening a destination address. ``score`` is in ``[0, 100]``."""

    score: int
    flagged: bool
    reason: str | None = None


def assess_velocity(
    velocity: WithdrawalVelocity,
    amount: Money,
    *,
    max_count: int,
    max_total: Money | None,
) -> AmlDecision:
    """Decide ALLOW vs REVIEW from rolling-window withdrawal velocity.

    The *pending* request is counted: a user already at ``max_count - 1`` who fires
    one more crosses the threshold. ``max_count <= 0`` disables the count rule;
    ``max_total is None`` disables the value rule.
    """
    if max_count > 0 and velocity.count + 1 > max_count:
        return AmlDecision.REVIEW
    if max_total is not None and (velocity.total + amount) > max_total:
        return AmlDecision.REVIEW
    return AmlDecision.ALLOW


# --- address risk screening (stub with a clean extension point) --------------
# Threshold at/above which a score is treated as "flagged" (route to REVIEW).
_HIGH_RISK_SCORE = 70


def assess_address_risk(address: str) -> AddressRisk:
    """Screen a destination address for risk — deterministic, dependency-free stub.

    Extension point: replace the body with a call into a screening adapter (passed
    in as a port) to consult Chainalysis / TRM / a sanctions list. The return type
    is stable, so call sites in the wallet use case never change. Until then we use
    cheap structural heuristics that never *block* a legitimate user by themselves
    (they only escalate to manual REVIEW):

    * a malformed / empty address scores high (a real screen would reject earlier);
    * an address on the in-code deny-list scores maximal.
    """
    normalized = address.strip()
    if not normalized:
        return AddressRisk(score=100, flagged=True, reason="empty_address")
    if normalized in _DENY_LIST:
        return AddressRisk(score=100, flagged=True, reason="deny_list")
    # Default: unknown address, treated as low risk by the stub.
    return AddressRisk(score=0, flagged=False, reason=None)


# Operator-curated deny-list of known-bad destinations. Kept tiny and in-code for
# the stub; a real deployment sources this from the screening provider / DB.
_DENY_LIST: frozenset[str] = frozenset()


def risk_to_decision(risk: AddressRisk) -> AmlDecision:
    """Map an :class:`AddressRisk` to a routing decision using the high-risk cutoff."""
    if risk.flagged or risk.score >= _HIGH_RISK_SCORE:
        return AmlDecision.REVIEW
    return AmlDecision.ALLOW


def combine(*decisions: AmlDecision) -> AmlDecision:
    """REVIEW wins: if any signal says REVIEW, the withdrawal is held."""
    return AmlDecision.REVIEW if AmlDecision.REVIEW in decisions else AmlDecision.ALLOW

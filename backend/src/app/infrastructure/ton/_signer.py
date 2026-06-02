"""Hot-wallet jetton signing & broadcast (optional ``pytoniq`` extra).

Isolated here so the rest of the system installs and runs without native crypto.
``pytoniq`` is imported inside the function; if the extra isn't installed the call
returns a typed failure rather than raising at import time.
"""

from __future__ import annotations

from app.application.ports import BroadcastResult
from app.domain.money import Money
from app.infrastructure.config import Settings


async def sign_and_broadcast_jetton(
    settings: Settings, to_address: str, amount: Money, memo: str | None
) -> BroadcastResult:
    try:
        from pytoniq import LiteBalancer, WalletV4R2  # noqa: F401
    except ImportError as exc:
        return BroadcastResult(
            tx_hash="", ok=False, error=f"pytoniq not installed ({exc}); install the 'ton' extra"
        )
    # A full implementation derives the wallet from the mnemonic, builds the jetton
    # transfer body (transfer op, destination, forward payload = memo), and broadcasts
    # via a LiteBalancer. Withheld here because no live mnemonic is provisioned; the
    # withdrawal processor treats this as a transient failure and the funds stay
    # reserved/refundable, never lost.
    return BroadcastResult(
        tx_hash="", ok=False, error="signing not provisioned in this environment"
    )

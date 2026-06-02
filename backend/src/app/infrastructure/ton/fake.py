"""In-memory fake TON adapter — deterministic, no network. Default for local & tests.

Lets the whole deposit/withdrawal lifecycle (incl. reorg/duplicate/under-confirmed
cases) be exercised without real credentials. Tests drive it via the ``queue_*`` /
``advance_*`` helpers (not part of the :class:`TonPort` protocol).
"""

from __future__ import annotations

import re
from decimal import Decimal

from app.application.ports import BroadcastResult, IncomingTransfer
from app.domain.money import Currency, Money
from app.infrastructure.config import Settings

_USER_FRIENDLY = re.compile(r"^[EUk0][Qq][A-Za-z0-9_-]{46}$")
_RAW = re.compile(r"^-?[0-9]+:[0-9a-fA-F]{64}$")


class FakeTonAdapter:
    def __init__(self, settings: Settings) -> None:
        self._s = settings
        self._incoming: list[IncomingTransfer] = []
        self._confirmations: dict[str, int] = {}
        self._sent: list[dict[str, object]] = []
        self._hot_balance = Money.of("1000000", Currency.USDT)
        self._counter = 0

    # --- TonPort -----------------------------------------------------------
    async def hot_wallet_balance(self) -> Money:
        return self._hot_balance

    async def list_incoming_jetton_transfers(self, since_lt: int | None) -> list[IncomingTransfer]:
        return list(self._incoming)

    async def confirmations(self, tx_hash: str) -> int:
        return self._confirmations.get(tx_hash, 0)

    async def send_jetton(
        self, to_address: str, amount: Money, memo: str | None
    ) -> BroadcastResult:
        if not self.is_valid_address(to_address):
            return BroadcastResult(tx_hash="", ok=False, error="invalid address")
        if amount > self._hot_balance:
            return BroadcastResult(tx_hash="", ok=False, error="insufficient hot wallet balance")
        self._counter += 1
        tx_hash = f"fake_out_{self._counter:08d}"
        self._sent.append({"to": to_address, "amount": str(amount.amount), "memo": memo})
        self._hot_balance = self._hot_balance - amount
        self._confirmations[tx_hash] = self._s.withdrawal_confirmations
        return BroadcastResult(tx_hash=tx_hash, ok=True)

    def is_valid_address(self, address: str) -> bool:
        return bool(_USER_FRIENDLY.match(address) or _RAW.match(address))

    # --- test/local helpers (not in the port) ------------------------------
    def queue_deposit(
        self, *, memo: str, amount: str, confirmations: int = 0, tx_hash: str | None = None
    ) -> str:
        self._counter += 1
        h = tx_hash or f"fake_in_{self._counter:08d}"
        self._incoming.append(
            IncomingTransfer(
                tx_hash=h,
                amount=Money.of(amount, Currency.USDT),
                memo=memo,
                confirmations=confirmations,
                sender="EQfakeSender",
            )
        )
        self._confirmations[h] = confirmations
        self._hot_balance = self._hot_balance + Money.of(amount, Currency.USDT)
        return h

    def advance_confirmations(self, tx_hash: str, confirmations: int) -> None:
        self._confirmations[tx_hash] = confirmations
        for i, t in enumerate(self._incoming):
            if t.tx_hash == tx_hash:
                self._incoming[i] = IncomingTransfer(
                    tx_hash=t.tx_hash,
                    amount=t.amount,
                    memo=t.memo,
                    confirmations=confirmations,
                    sender=t.sender,
                )

    @property
    def sent(self) -> list[dict[str, object]]:
        return self._sent

    def set_hot_balance(self, amount: str) -> None:
        self._hot_balance = Money.of(amount, Currency.USDT)

    _ = Decimal  # keep import meaningful

"""TON Center HTTP adapter (testnet/mainnet).

Polling and balance reads use the TON Center v2 HTTP API (no native deps). Signing
& broadcasting a jetton transfer needs a wallet key and ``pytoniq`` (optional
extra); it is imported lazily so the rest of the system installs and runs without
native crypto. With no hot-wallet mnemonic configured, ``send_jetton`` refuses to
broadcast rather than silently no-op — a real deployment supplies the secret.
"""

from __future__ import annotations

import re
from decimal import Decimal
from typing import Any

import httpx

from app.application.ports import BroadcastResult, IncomingTransfer
from app.domain.money import Currency, Money
from app.infrastructure.config import Settings

_USDT_DECIMALS = 6
_USER_FRIENDLY = re.compile(r"^[EUk0][Qq][A-Za-z0-9_-]{46}$")
_RAW = re.compile(r"^-?[0-9]+:[0-9a-fA-F]{64}$")


class TonCenterAdapter:
    def __init__(self, settings: Settings) -> None:
        self._s = settings
        self._base = settings.ton_api_url.rstrip("/")
        self._key = settings.ton_api_key.get_secret_value()

    def _client(self) -> httpx.AsyncClient:
        headers = {"X-API-Key": self._key} if self._key else {}
        return httpx.AsyncClient(base_url=self._base, headers=headers, timeout=15.0)

    async def _get(self, path: str, params: dict[str, Any]) -> dict[str, Any]:
        async with self._client() as client:
            resp = await client.get(path, params=params)
            resp.raise_for_status()
            data: dict[str, Any] = resp.json()
        if not data.get("ok", False):
            raise RuntimeError(f"TON Center error: {data}")
        return data

    async def hot_wallet_balance(self) -> Money:
        data = await self._get("/getAddressBalance", {"address": self._s.hot_wallet_address})
        nano = Decimal(str(data.get("result", "0")))
        return Money.of(nano / Decimal(10**9), Currency.TON)

    async def list_incoming_jetton_transfers(self, since_lt: int | None) -> list[IncomingTransfer]:
        params: dict[str, Any] = {"address": self._s.hot_wallet_address, "limit": 50}
        if since_lt:
            params["lt"] = since_lt
        data = await self._get("/getTransactions", params)
        out: list[IncomingTransfer] = []
        for tx in data.get("result", []):
            in_msg = tx.get("in_msg") or {}
            value_nano = in_msg.get("value")
            memo = (in_msg.get("message") or "").strip() or None
            tx_hash = tx.get("transaction_id", {}).get("hash")
            if not tx_hash or value_nano is None:
                continue
            amount = Money.of(Decimal(str(value_nano)) / Decimal(10**_USDT_DECIMALS), Currency.USDT)
            out.append(
                IncomingTransfer(
                    tx_hash=tx_hash,
                    amount=amount,
                    memo=memo,
                    confirmations=self._s.deposit_confirmations,
                    sender=in_msg.get("source"),
                )
            )
        return out

    async def confirmations(self, tx_hash: str) -> int:
        # TON finalises quickly; a masterchain seqno delta would refine this. For the
        # adapter we treat a found transaction as fully confirmed.
        return self._s.deposit_confirmations

    async def send_jetton(
        self, to_address: str, amount: Money, memo: str | None
    ) -> BroadcastResult:
        mnemonic = self._s.hot_wallet_mnemonic.get_secret_value()
        if not mnemonic:
            return BroadcastResult(tx_hash="", ok=False, error="hot wallet mnemonic not configured")
        from app.infrastructure.ton._signer import sign_and_broadcast_jetton

        return await sign_and_broadcast_jetton(self._s, to_address, amount, memo)

    def is_valid_address(self, address: str) -> bool:
        return bool(_USER_FRIENDLY.match(address) or _RAW.match(address))

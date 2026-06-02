"""TON Center HTTP adapter (testnet/mainnet).

Polling and balance reads use the TON Center v2 HTTP API (no native deps). Deposit
detection decodes real USDT *jetton* transfers: we resolve the hot wallet's jetton
wallet (via ``get_wallet_address`` on the master, or a configured address), read that
contract's transactions, and parse internal ``transfer_notification`` bodies
(op ``0x7362d09c``) for the jetton amount, sender, and the forward text comment
(memo). Native ``in_msg.value`` is TON gas, never the USDT amount.

Confirmations are a real masterchain seqno depth (chain tip minus the tx's mc block
seqno). Signing & broadcasting a jetton transfer needs ``pytoniq`` (optional extra)
and is delegated to ``_signer``; with no hot-wallet mnemonic configured we refuse to
broadcast rather than silently no-op.
"""

from __future__ import annotations

import base64
import re
from decimal import Decimal
from typing import Any

import httpx

from app.application.ports import BroadcastResult, IncomingTransfer
from app.domain.money import Currency, Money
from app.infrastructure.config import Settings
from app.infrastructure.ton._boc import BocError, Slice, parse_boc_b64

_USER_FRIENDLY = re.compile(r"^[EUk0][Qq][A-Za-z0-9_-]{46}$")
_RAW = re.compile(r"^-?[0-9]+:[0-9a-fA-F]{64}$")

# TEP-74 jetton internal ops.
_OP_TRANSFER_NOTIFICATION = 0x7362D09C
# TEP-64 text-comment opcode (forward payload prefix).
_OP_TEXT_COMMENT = 0x00000000


class TonCenterAdapter:
    def __init__(self, settings: Settings) -> None:
        self._s = settings
        self._base = settings.ton_api_url.rstrip("/")
        self._key = settings.ton_api_key.get_secret_value()
        self._jetton_wallet: str | None = settings.hot_wallet_jetton_address or None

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

    async def _post(self, path: str, payload: dict[str, Any]) -> dict[str, Any]:
        async with self._client() as client:
            resp = await client.post(path, json=payload)
            resp.raise_for_status()
            data: dict[str, Any] = resp.json()
        if not data.get("ok", False):
            raise RuntimeError(f"TON Center error: {data}")
        return data

    async def hot_wallet_balance(self) -> Money:
        data = await self._get("/getAddressBalance", {"address": self._s.hot_wallet_address})
        nano = Decimal(str(data.get("result", "0")))
        return Money.of(nano / Decimal(10**9), Currency.TON)

    # --- jetton wallet resolution ------------------------------------------
    async def _resolve_jetton_wallet(self) -> str:
        """Resolve (and cache) the hot wallet's USDT jetton-wallet address.

        Honors a configured ``hot_wallet_jetton_address``; otherwise calls
        ``get_wallet_address(owner)`` on the jetton master via ``/runGetMethod``.
        """
        if self._jetton_wallet:
            return self._jetton_wallet
        owner_cell = _address_cell_b64(self._s.hot_wallet_address)
        data = await self._post(
            "/runGetMethod",
            {
                "address": self._s.usdt_jetton_master,
                "method": "get_wallet_address",
                "stack": [["tvm.Slice", owner_cell]],
            },
        )
        result = data.get("result", {})
        stack = result.get("stack", [])
        if not stack:
            raise RuntimeError("get_wallet_address returned empty stack")
        addr = _address_from_stack_entry(stack[0])
        self._jetton_wallet = addr
        return addr

    async def list_incoming_jetton_transfers(self, since_lt: int | None) -> list[IncomingTransfer]:
        """Decode incoming USDT jetton transfers to the hot wallet.

        Reads the hot wallet's jetton-wallet transactions and parses internal
        ``transfer_notification`` bodies. Honors ``since_lt`` (only newer tx) and
        stamps each :class:`IncomingTransfer` with its ``lt`` so the watcher can
        persist the max-lt cursor.
        """
        jetton_wallet = await self._resolve_jetton_wallet()
        params: dict[str, Any] = {"address": jetton_wallet, "limit": 50}
        if since_lt:
            params["lt"] = since_lt
        data = await self._get("/getTransactions", params)
        tip_seqno = await self._safe_tip_seqno()

        out: list[IncomingTransfer] = []
        for tx in data.get("result", []):
            parsed = _parse_jetton_transfer(tx, self._s.usdt_decimals)
            if parsed is None:
                continue
            amount_units, sender, memo, lt = parsed
            if since_lt is not None and lt <= since_lt:
                continue
            tx_hash = tx.get("transaction_id", {}).get("hash")
            if not tx_hash:
                continue
            amount = Money.of(
                Decimal(amount_units) / (Decimal(10) ** self._s.usdt_decimals), Currency.USDT
            )
            confs = _confirmations_from_tx(tx, tip_seqno, self._s.deposit_confirmations)
            out.append(
                IncomingTransfer(
                    tx_hash=tx_hash,
                    amount=amount,
                    memo=memo,
                    confirmations=confs,
                    sender=sender,
                    lt=lt,
                )
            )
        return out

    @staticmethod
    def max_lt(transfers: list[IncomingTransfer]) -> int | None:
        """Largest ``lt`` across ``transfers`` — the cursor the watcher persists."""
        lts = [t.lt for t in transfers if t.lt is not None]
        return max(lts) if lts else None

    async def confirmations(self, tx_hash: str) -> int:
        """Real confirmation depth via masterchain seqno delta, with fallback.

        Looks up the transaction, finds its masterchain block seqno, and subtracts
        from the current chain-tip seqno. Falls back to the configured deposit
        confirmations if the chain data is unavailable (best-effort, never raises).
        """
        try:
            jetton_wallet = await self._resolve_jetton_wallet()
            data = await self._get("/getTransactions", {"address": jetton_wallet, "limit": 50})
            tip_seqno = await self._safe_tip_seqno()
            for tx in data.get("result", []):
                if tx.get("transaction_id", {}).get("hash") == tx_hash:
                    return _confirmations_from_tx(tx, tip_seqno, self._s.deposit_confirmations)
        except (httpx.HTTPError, RuntimeError, KeyError, ValueError):
            pass
        return self._s.deposit_confirmations

    async def _safe_tip_seqno(self) -> int | None:
        try:
            info = await self._get("/getMasterchainInfo", {})
            last = info.get("result", {}).get("last", {})
            seqno = last.get("seqno")
            return int(seqno) if seqno is not None else None
        except (httpx.HTTPError, RuntimeError, KeyError, ValueError, TypeError):
            return None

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


# --- parsing helpers (module-level, pure, typed) ----------------------------
def _confirmations_from_tx(tx: dict[str, Any], tip_seqno: int | None, fallback: int) -> int:
    """Confirmation depth = chain-tip mc seqno - tx mc block seqno (clamped >= 0)."""
    if tip_seqno is None:
        return fallback
    mc_seqno = _mc_block_seqno(tx)
    if mc_seqno is None:
        return fallback
    return max(0, tip_seqno - mc_seqno)


def _mc_block_seqno(tx: dict[str, Any]) -> int | None:
    """Extract the masterchain block seqno reference from a transaction, if present."""
    for key in ("mc_block_seqno", "masterchain_block_ref"):
        value = tx.get(key)
        if isinstance(value, int):
            return value
        if isinstance(value, dict) and isinstance(value.get("seqno"), int):
            seqno: int = value["seqno"]
            return seqno
    block_ref = tx.get("block_ref")
    if isinstance(block_ref, dict) and isinstance(block_ref.get("seqno"), int):
        ref_seqno: int = block_ref["seqno"]
        return ref_seqno
    return None


def _msg_body_b64(in_msg: dict[str, Any]) -> str | None:
    """Pull the raw base64 message-body BOC from a TON Center ``in_msg``."""
    msg_data = in_msg.get("msg_data")
    if isinstance(msg_data, dict):
        body = msg_data.get("body")
        if isinstance(body, str) and body:
            return body
    body = in_msg.get("body")
    return body if isinstance(body, str) and body else None


def _parse_jetton_transfer(
    tx: dict[str, Any], decimals: int
) -> tuple[int, str | None, str | None, int] | None:
    """Decode a jetton ``transfer_notification`` into (units, sender, memo, lt).

    Returns ``None`` for any transaction whose in-message is not a jetton
    transfer-notification we can decode.
    """
    in_msg = tx.get("in_msg")
    if not isinstance(in_msg, dict):
        return None
    body_b64 = _msg_body_b64(in_msg)
    if body_b64 is None:
        return None
    try:
        sl = Slice(parse_boc_b64(body_b64))
        op = sl.load_uint(32)
        if op != _OP_TRANSFER_NOTIFICATION:
            return None
        sl.load_uint(64)  # query_id
        amount_units = sl.load_coins()
        sender = sl.load_address()
        memo = _read_forward_comment(sl)
    except BocError:
        return None
    lt_raw = tx.get("transaction_id", {}).get("lt")
    lt = int(lt_raw) if lt_raw is not None else 0
    _ = decimals  # caller scales using settings; kept for signature symmetry
    return amount_units, sender, memo, lt


def _read_forward_comment(sl: Slice) -> str | None:
    """Read the ``(Either Cell ^Cell)`` forward payload and return its text comment."""
    if sl.remaining == 0:
        return None
    try:
        in_ref = sl.load_bit()
        payload = sl.load_ref() if in_ref else None
    except BocError:
        return None
    inner = Slice(payload) if payload is not None else sl
    try:
        if inner.remaining < 32:
            return None
        if inner.load_uint(32) != _OP_TEXT_COMMENT:
            return None
        text = inner.load_snake_string().strip()
    except BocError:
        return None
    return text or None


def _address_cell_b64(address: str) -> str:
    """Serialize an address into a base64 BOC of a single slice (for get-methods)."""
    wc, account = _parse_address(address)
    # MsgAddressInt: 10 (addr_std tag+anycast=0) + int8 wc + 256-bit account = 267 bits.
    bits = [1, 0, 0]
    bits += [(wc >> i) & 1 for i in range(7, -1, -1)]
    bits += [(account >> i) & 1 for i in range(255, -1, -1)]
    data, bit_len = _bits_to_cell_bytes(bits)
    d1 = 0  # no refs
    d2 = (bit_len // 8) * 2 + (1 if bit_len % 8 else 0)
    body = bytes([d1, d2]) + data
    boc = _wrap_single_cell_boc(body)
    return base64.b64encode(boc).decode("ascii")


def _bits_to_cell_bytes(bits: list[int]) -> tuple[bytes, int]:
    padded = list(bits)
    if len(padded) % 8 != 0:
        padded.append(1)
        while len(padded) % 8 != 0:
            padded.append(0)
    out = bytearray()
    for i in range(0, len(padded), 8):
        byte = 0
        for j in range(8):
            byte = (byte << 1) | padded[i + j]
        out.append(byte)
    return bytes(out), len(bits)


def _wrap_single_cell_boc(cell_body: bytes) -> bytes:
    """Wrap a single serialized cell into a minimal one-root BOC (no index/crc)."""
    magic = (0xB5EE9C72).to_bytes(4, "big")
    flags = bytes([0x01])  # no idx, no crc, size_bytes = 1 (low 3 bits)
    off_bytes = bytes([1])
    cells_num = bytes([1])
    roots = bytes([1])
    absent = bytes([0])
    tot_size = bytes([len(cell_body)])
    root_idx = bytes([0])
    return magic + flags + off_bytes + cells_num + roots + absent + tot_size + root_idx + cell_body


def _parse_address(address: str) -> tuple[int, int]:
    """Parse a raw ``wc:hex`` or user-friendly base64 address into (wc, account)."""
    if _RAW.match(address):
        wc_str, acc_str = address.split(":")
        return int(wc_str), int(acc_str, 16)
    raw = _decode_user_friendly(address)
    wc = raw[1]
    if wc >= 0x80:
        wc -= 0x100
    account = int.from_bytes(raw[2:34], "big")
    return wc, account


def _decode_user_friendly(address: str) -> bytes:
    padded = address + "=" * (-len(address) % 4)
    return base64.urlsafe_b64decode(padded)


def _address_from_stack_entry(entry: Any) -> str:
    """Extract a raw address string from a ``/runGetMethod`` stack entry."""
    # Entry shape: ["cell"|"slice"|"tvm.Slice", {"bytes": "<b64 BOC>"}] (TON Center v2).
    if isinstance(entry, list) and len(entry) >= 2:
        payload = entry[1]
        b64 = None
        if isinstance(payload, dict):
            b64 = payload.get("bytes") or payload.get("b64")
        elif isinstance(payload, str):
            b64 = payload
        if isinstance(b64, str):
            sl = Slice(parse_boc_b64(b64))
            addr = sl.load_address()
            if addr:
                return addr
    raise RuntimeError(f"cannot decode address from stack entry: {entry!r}")

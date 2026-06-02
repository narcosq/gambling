"""Hot-wallet jetton signing & broadcast (optional ``pytoniq`` extra).

Isolated here so the rest of the system installs and runs without native crypto.
``pytoniq`` is imported inside the function; if the extra isn't installed the call
returns a typed failure rather than raising at import time.

The transfer is a standard TEP-74 jetton ``transfer`` (op ``0x0f8a7ea5``) sent from
the hot wallet's *jetton wallet* (the contract owned by the hot wallet for the USDT
master). We derive the hot ``WalletV4R2`` from the mnemonic, resolve the owner's
jetton-wallet address via ``get_wallet_address`` on the master, build a correct body
(query_id, amount in jetton units, destination, response_destination, forward TON
amount, and a text-comment forward payload = memo) and broadcast over a
``LiteBalancer``. Amounts are ``Decimal`` end-to-end — never ``float``.

pytoniq is in mypy's ``ignore_missing_imports`` list, so symbols imported from it are
typed as ``Any`` inside the function. We keep all such usage local to the function
and only hand typed primitives (``int``, ``str``) to module-level helpers.
"""

from __future__ import annotations

from decimal import Decimal

from app.application.ports import BroadcastResult
from app.domain.money import Money
from app.infrastructure.config import Settings

# TEP-74 / TEP-64 magic numbers.
_OP_JETTON_TRANSFER = 0x0F8A7EA5
_OP_TEXT_COMMENT = 0x00000000
# A small amount of TON to attach to the internal transfer so the jetton-wallet
# contracts have gas for the notification chain (change returns via response dest).
_TRANSFER_GAS_TON = Decimal("0.05")
# Tiny forward amount so the recipient gets a transfer_notification carrying the memo.
_FORWARD_TON = Decimal("0.000000001")
_NANO = Decimal(10) ** 9


def _to_jetton_units(amount: Money, decimals: int) -> int:
    """Scale a :class:`Money` to integer jetton units at ``decimals`` precision."""
    scaled = amount.quantize(decimals).amount * (Decimal(10) ** decimals)
    return int(scaled.to_integral_value())


def _to_nano(amount: Decimal) -> int:
    return int((amount * _NANO).to_integral_value())


def _extract_tx_hash(result: object, body_hash: bytes | str | None) -> str:
    """Best-effort tx hash from a broadcast result, falling back to the body hash.

    Different ``pytoniq`` versions return different shapes from ``transfer``; accept a
    string, an object exposing ``.hash``/``.tx_hash``, or fall back to the external
    message body cell hash (stable and unique for the broadcast).
    """
    if isinstance(result, str) and result:
        return result
    for attr in ("tx_hash", "hash"):
        value = getattr(result, attr, None)
        if isinstance(value, bytes):
            return value.hex()
        if isinstance(value, str) and value:
            return value
    if isinstance(body_hash, bytes):
        return body_hash.hex()
    return body_hash if isinstance(body_hash, str) else ""


async def sign_and_broadcast_jetton(
    settings: Settings, to_address: str, amount: Money, memo: str | None
) -> BroadcastResult:
    """Sign and broadcast a USDT jetton transfer from the hot wallet.

    Returns ``BroadcastResult(ok=True, tx_hash=...)`` on success and a typed
    failure otherwise (missing extra, unset mnemonic, or any broadcast error).
    The caller (withdrawal processor) treats a failure as transient and refunds.
    """
    try:
        from pytoniq import Address, LiteBalancer, WalletV4R2, begin_cell
    except ImportError as exc:
        return BroadcastResult(
            tx_hash="", ok=False, error=f"pytoniq not installed ({exc}); install the 'ton' extra"
        )

    mnemonic_raw = settings.hot_wallet_mnemonic.get_secret_value().strip()
    if not mnemonic_raw:
        return BroadcastResult(tx_hash="", ok=False, error="hot wallet mnemonic not configured")
    mnemonics = mnemonic_raw.split()

    is_testnet = settings.ton_network != "mainnet"
    provider = (
        LiteBalancer.from_testnet_config(trust_level=2)
        if is_testnet
        else LiteBalancer.from_mainnet_config(trust_level=2)
    )

    jetton_units = _to_jetton_units(amount, settings.usdt_decimals)
    gas_nano = _to_nano(_TRANSFER_GAS_TON)
    forward_nano = _to_nano(_FORWARD_TON)

    try:
        await provider.start_up()
        try:
            wallet = await WalletV4R2.from_mnemonic(provider=provider, mnemonics=mnemonics)

            # Resolve the hot wallet's own jetton-wallet contract for this master.
            if settings.hot_wallet_jetton_address:
                jetton_wallet = Address(settings.hot_wallet_jetton_address)
            else:
                owner_slice = begin_cell().store_address(wallet.address).end_cell().begin_parse()
                stack = await provider.run_get_method(
                    address=Address(settings.usdt_jetton_master),
                    method="get_wallet_address",
                    stack=[owner_slice],
                )
                jetton_wallet = stack[0].load_address()

            # Forward payload = TEP-64 text comment (memo), or empty.
            forward_payload = None
            if memo:
                forward_payload = (
                    begin_cell()
                    .store_uint(_OP_TEXT_COMMENT, 32)
                    .store_snake_string(memo)
                    .end_cell()
                )

            body_builder = (
                begin_cell()
                .store_uint(_OP_JETTON_TRANSFER, 32)  # op: transfer
                .store_uint(0, 64)  # query_id
                .store_coins(jetton_units)  # jetton amount (integer units)
                .store_address(Address(to_address))  # destination owner
                .store_address(wallet.address)  # response_destination (change/gas back)
                .store_bit(0)  # custom_payload: none
                .store_coins(forward_nano)  # forward_ton_amount
            )
            if forward_payload is None:
                body_builder = body_builder.store_bit(0)  # forward_payload in-place, empty
            else:
                body_builder = body_builder.store_bit(1).store_ref(forward_payload)
            body = body_builder.end_cell()

            result = await wallet.transfer(destination=jetton_wallet, amount=gas_nano, body=body)
            body_hash = getattr(body, "hash", None)
            return BroadcastResult(tx_hash=_extract_tx_hash(result, body_hash), ok=True)
        finally:
            await provider.close_all()
    except Exception as exc:
        # Surface any broadcast failure as a typed result; the processor refunds.
        return BroadcastResult(tx_hash="", ok=False, error=f"broadcast failed: {exc}")

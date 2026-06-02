"""Unit tests for the real TON on-chain decode/scale logic (no network, no pytoniq).

Covers the stdlib BOC cell reader, jetton ``transfer_notification`` decoding (amount
in jetton units, sender, snake-string memo — both ref and in-place forward payloads),
the masterchain-seqno confirmation depth, the ``since_lt`` cursor / ``max_lt`` helper,
and the signer's typed failures when the optional ``pytoniq`` extra is absent.
"""

from __future__ import annotations

import base64
from decimal import Decimal

import pytest

from app.application.ports import IncomingTransfer
from app.domain.money import Currency, Money
from app.infrastructure.config import Settings
from app.infrastructure.ton._boc import Slice, parse_boc_b64
from app.infrastructure.ton._signer import (
    _to_jetton_units,
    _to_nano,
    sign_and_broadcast_jetton,
)
from app.infrastructure.ton.toncenter import (
    TonCenterAdapter,
    _address_cell_b64,
    _address_from_stack_entry,
    _confirmations_from_tx,
    _mc_block_seqno,
    _parse_jetton_transfer,
)

_OP_TRANSFER_NOTIFICATION = 0x7362D09C


class _CellBuilder:
    """Minimal cell builder matching the ``_boc`` reader's bit/ref semantics."""

    def __init__(self) -> None:
        self.bits: list[int] = []
        self.refs: list[_CellBuilder] = []

    def u(self, value: int, n: int) -> _CellBuilder:
        for i in range(n - 1, -1, -1):
            self.bits.append((value >> i) & 1)
        return self

    def coins(self, value: int) -> _CellBuilder:
        if value == 0:
            return self.u(0, 4)
        nbytes = (value.bit_length() + 7) // 8
        return self.u(nbytes, 4).u(value, nbytes * 8)

    def addr(self, wc: int, account: int) -> _CellBuilder:
        return self.u(2, 2).u(0, 1).u(wc & 0xFF, 8).u(account, 256)

    def snake(self, text: str) -> _CellBuilder:
        for byte in text.encode():
            self.u(byte, 8)
        return self

    def ref(self, child: _CellBuilder) -> _CellBuilder:
        self.refs.append(child)
        return self


def _serialize(root: _CellBuilder) -> str:
    order: list[_CellBuilder] = [root]
    index: dict[int, int] = {id(root): 0}
    i = 0
    while i < len(order):
        for child in order[i].refs:
            if id(child) not in index:
                index[id(child)] = len(order)
                order.append(child)
        i += 1
    flat = bytearray()
    for cell in order:
        bits = cell.bits[:]
        full = len(bits) % 8 == 0
        if not full:
            bits.append(1)
            while len(bits) % 8:
                bits.append(0)
        data = bytearray()
        for k in range(0, len(bits), 8):
            byte = 0
            for j in range(8):
                byte = (byte << 1) | bits[k + j]
            data.append(byte)
        d1 = len(cell.refs)
        d2 = (len(cell.bits) // 8) * 2 + (1 if len(cell.bits) % 8 else 0)
        flat += bytes([d1, d2]) + bytes(data) + bytes(index[id(r)] for r in cell.refs)
    magic = (0xB5EE9C72).to_bytes(4, "big")
    boc = magic + bytes([0x01, 1, len(order), 1, 0, len(flat), 0]) + bytes(flat)
    return base64.b64encode(boc).decode()


def _notification_tx(*, units: int, account_hex: str, memo: str | None, lt: int, in_place: bool):
    body = (
        _CellBuilder()
        .u(_OP_TRANSFER_NOTIFICATION, 32)
        .u(7, 64)  # query_id
        .coins(units)
        .addr(0, int(account_hex, 16))
    )
    if memo is None:
        body = body.u(0, 1)  # empty in-place forward payload
    elif in_place:
        body = body.u(0, 1).u(0, 32).snake(memo)
    else:
        comment = _CellBuilder().u(0, 32).snake(memo)
        body = body.u(1, 1).ref(comment)
    return {
        "in_msg": {"msg_data": {"body": _serialize(body)}},
        "transaction_id": {"lt": lt, "hash": f"hash-{lt}"},
        "mc_block_seqno": 100,
    }


# --- decode tests -----------------------------------------------------------
@pytest.mark.parametrize("in_place", [True, False])
def test_parse_jetton_transfer_decodes_amount_sender_memo(in_place: bool) -> None:
    acct = "cd" * 32
    tx = _notification_tx(
        units=1_500_000, account_hex=acct, memo="AURUM-7", lt=42, in_place=in_place
    )
    parsed = _parse_jetton_transfer(tx, 6)
    assert parsed is not None
    units, sender, memo, lt = parsed
    assert units == 1_500_000
    assert sender == f"0:{acct}"
    assert memo == "AURUM-7"
    assert lt == 42


def test_parse_jetton_transfer_no_memo() -> None:
    tx = _notification_tx(units=10, account_hex="ab" * 32, memo=None, lt=1, in_place=True)
    parsed = _parse_jetton_transfer(tx, 6)
    assert parsed is not None
    assert parsed[2] is None  # memo


def test_parse_ignores_non_notification_body() -> None:
    body = _CellBuilder().u(0xDEADBEEF, 32)
    tx = {"in_msg": {"msg_data": {"body": _serialize(body)}}, "transaction_id": {"lt": 1}}
    assert _parse_jetton_transfer(tx, 6) is None


def test_parse_ignores_garbage_body() -> None:
    tx = {"in_msg": {"msg_data": {"body": "not-valid-base64-boc!!"}}, "transaction_id": {"lt": 1}}
    assert _parse_jetton_transfer(tx, 6) is None


def test_address_cell_roundtrip() -> None:
    addr = "0:" + "ab" * 32
    sl = Slice(parse_boc_b64(_address_cell_b64(addr)))
    assert sl.load_address() == addr


def test_address_from_stack_entry() -> None:
    addr = "-1:" + "ff" * 32
    entry = ["tvm.Slice", {"bytes": _address_cell_b64(addr)}]
    assert _address_from_stack_entry(entry) == addr


# --- confirmations ----------------------------------------------------------
def test_confirmations_from_seqno_delta() -> None:
    tx = {"mc_block_seqno": 100}
    assert _confirmations_from_tx(tx, 130, fallback=12) == 30


def test_confirmations_fallback_when_tip_unknown() -> None:
    assert _confirmations_from_tx({"mc_block_seqno": 100}, None, fallback=12) == 12


def test_confirmations_fallback_when_no_block_ref() -> None:
    assert _confirmations_from_tx({}, 130, fallback=12) == 12


def test_confirmations_never_negative() -> None:
    assert _confirmations_from_tx({"mc_block_seqno": 200}, 130, fallback=12) == 0


def test_mc_block_seqno_variants() -> None:
    assert _mc_block_seqno({"mc_block_seqno": 5}) == 5
    assert _mc_block_seqno({"masterchain_block_ref": {"seqno": 6}}) == 6
    assert _mc_block_seqno({"block_ref": {"seqno": 7}}) == 7
    assert _mc_block_seqno({}) is None


# --- cursor -----------------------------------------------------------------
def test_max_lt_cursor() -> None:
    def mk(lt: int | None) -> IncomingTransfer:
        return IncomingTransfer(
            tx_hash="h",
            amount=Money.zero(Currency.USDT),
            memo=None,
            confirmations=0,
            sender=None,
            lt=lt,
        )

    assert TonCenterAdapter.max_lt([mk(3), mk(9), mk(5)]) == 9
    assert TonCenterAdapter.max_lt([mk(None), mk(None)]) is None
    assert TonCenterAdapter.max_lt([]) is None


# --- signer scaling & typed failures ---------------------------------------
def test_jetton_unit_scaling_is_exact() -> None:
    assert _to_jetton_units(Money.of("1.5", Currency.USDT), 6) == 1_500_000
    assert _to_jetton_units(Money.of("0.000001", Currency.USDT), 6) == 1
    assert _to_nano(Decimal("0.05")) == 50_000_000


async def test_signer_typed_failure_without_pytoniq() -> None:
    # pytoniq is an optional extra; absent in the test env → clean typed failure.
    s = Settings(env="test")
    result = await sign_and_broadcast_jetton(s, "EQ" + "a" * 46, Money.of("5", Currency.USDT), "m")
    assert result.ok is False
    assert result.tx_hash == ""
    assert result.error

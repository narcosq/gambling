"""Minimal stdlib BOC / cell reader for decoding TON jetton messages.

Only the slice of the BOC format we need is implemented: deserialize a single-root
bag-of-cells and walk cells bit-by-bit to read the fields of a jetton
``transfer_notification`` body and a ``get_wallet_address`` result. No third-party
deps — the toncenter deposit path must work without the optional ``pytoniq`` extra.

References: TON "Cells & Bag of Cells" serialization and TEP-74 jetton standard.
"""

from __future__ import annotations

import base64
from dataclasses import dataclass, field


class BocError(ValueError):
    """Raised when a BOC/cell cannot be parsed."""


@dataclass(slots=True)
class Cell:
    """A parsed TON cell: its bit payload plus references to child cells."""

    bits: list[int] = field(default_factory=list)
    refs: list[Cell] = field(default_factory=list)


def _read_int(data: bytes, offset: int, size: int) -> int:
    return int.from_bytes(data[offset : offset + size], "big")


def deserialize_boc(raw: bytes) -> Cell:
    """Deserialize a single-root BOC into its root :class:`Cell`."""
    if len(raw) < 5:
        raise BocError("BOC too short")
    if _read_int(raw, 0, 4) != 0xB5EE9C72:
        raise BocError("bad BOC magic")
    flags_size = raw[4]
    has_idx = bool(flags_size & 0x80)
    has_crc = bool(flags_size & 0x40)
    size_bytes = flags_size & 0x07
    off = 5
    off_bytes = raw[off]
    off += 1
    cells_num = _read_int(raw, off, size_bytes)
    off += size_bytes
    off += size_bytes  # roots
    off += size_bytes  # absent
    _tot_cells_size = _read_int(raw, off, off_bytes)
    off += off_bytes
    # root list (size_bytes each) — single root assumed
    off += size_bytes
    if has_idx:
        off += cells_num * off_bytes

    raw_cells: list[tuple[list[int], list[int]]] = []
    for _ in range(cells_num):
        if off + 2 > len(raw):
            raise BocError("truncated cell header")
        d1 = raw[off]
        d2 = raw[off + 1]
        off += 2
        ref_count = d1 & 0x07
        data_len = (d2 >> 1) + (d2 & 1)
        full = (d2 & 1) == 0
        cell_data = raw[off : off + data_len]
        off += data_len
        bits = _bytes_to_bits(cell_data, full)
        refs = [_read_int(raw, off + i * size_bytes, size_bytes) for i in range(ref_count)]
        off += ref_count * size_bytes
        raw_cells.append((bits, refs))

    if has_crc:
        off += 4

    cells: list[Cell] = [Cell() for _ in range(cells_num)]
    for idx, (bits, refs) in enumerate(raw_cells):
        cells[idx].bits = bits
        cells[idx].refs = [cells[r] for r in refs]
    return cells[0]


def _bytes_to_bits(data: bytes, full: bool) -> list[int]:
    bits: list[int] = []
    for byte in data:
        for shift in range(7, -1, -1):
            bits.append((byte >> shift) & 1)
    if not full and bits:
        # Strip the augmentation: drop trailing bits up to and including the last 1.
        while bits and bits[-1] == 0:
            bits.pop()
        if bits:
            bits.pop()
    return bits


class Slice:
    """Bit-cursor over a :class:`Cell` for reading typed fields."""

    def __init__(self, cell: Cell) -> None:
        self._bits = cell.bits
        self._refs = cell.refs
        self._pos = 0
        self._ref_pos = 0

    @property
    def remaining(self) -> int:
        return len(self._bits) - self._pos

    def load_uint(self, n: int) -> int:
        if self._pos + n > len(self._bits):
            raise BocError("not enough bits")
        value = 0
        for _ in range(n):
            value = (value << 1) | self._bits[self._pos]
            self._pos += 1
        return value

    def load_bit(self) -> int:
        return self.load_uint(1)

    def load_coins(self) -> int:
        """Read a ``VarUInteger 16`` (TON coins / jetton amount)."""
        length = self.load_uint(4)
        if length == 0:
            return 0
        return self.load_uint(length * 8)

    def load_address(self) -> str | None:
        """Read a ``MsgAddress`` and render it as a raw ``wc:hex`` address."""
        tag = self.load_uint(2)
        if tag == 0:
            return None  # addr_none
        if tag != 2:
            raise BocError(f"unsupported address tag {tag}")
        anycast = self.load_bit()
        if anycast:
            depth = self.load_uint(5)
            self.load_uint(depth)
        wc = self.load_uint(8)
        if wc >= 0x80:
            wc -= 0x100  # int8
        account = self.load_uint(256)
        return f"{wc}:{account:064x}"

    def load_ref(self) -> Cell:
        if self._ref_pos >= len(self._refs):
            raise BocError("no more refs")
        ref = self._refs[self._ref_pos]
        self._ref_pos += 1
        return ref

    def load_snake_string(self) -> str:
        """Read a snake-encoded UTF-8 string starting from the current position.

        Snake cells store the remaining bytes in the first ref, chained one ref deep
        per cell, until a cell with no further ref ends the string.
        """
        chunks = bytearray(_bits_to_bytes(self._bits[self._pos :]))
        self._pos = len(self._bits)
        node: Cell | None = self._refs[self._ref_pos] if self._ref_pos < len(self._refs) else None
        self._ref_pos = len(self._refs)
        while node is not None:
            chunks.extend(_bits_to_bytes(node.bits))
            node = node.refs[0] if node.refs else None
        return chunks.decode("utf-8", errors="replace")


def _bits_to_bytes(bits: list[int]) -> bytes:
    out = bytearray()
    for i in range(0, len(bits) - (len(bits) % 8), 8):
        byte = 0
        for j in range(8):
            byte = (byte << 1) | bits[i + j]
        out.append(byte)
    return bytes(out)


def parse_boc_b64(b64: str) -> Cell:
    """Decode a base64 BOC string into its root :class:`Cell`."""
    try:
        raw = base64.b64decode(b64)
    except (ValueError, base64.binascii.Error) as exc:  # type: ignore[attr-defined]
        raise BocError(f"bad base64 BOC: {exc}") from exc
    return deserialize_boc(raw)

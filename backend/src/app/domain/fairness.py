"""Provably-fair core.

The contract (must match the frontend verifier **byte-for-byte**):

* A **server seed** is 32 random bytes, transported as a 64-char lowercase hex
  string. Before any bet we publish its commitment ``sha256(server_seed_hex)``.
* The user sets a **client seed** (any UTF-8 string). A **nonce** increments per
  bet under a given (server, client) seed pair.
* The outcome byte stream is::

      digest(cursor) = HMAC_SHA256(key = utf8(server_seed_hex),
                                   msg = utf8(f"{client_seed}:{nonce}:{cursor}"))

  Concatenating ``digest(0) || digest(1) || …`` yields an unbounded byte stream;
  games consume as many bytes as they need (mines shuffle, slots reels, …).
* A uniform float in ``[0, 1)`` is derived from 4 big-endian bytes::

      f = uint32_be(bytes) / 2**32

  (Pure integer division by a power of two — exactly reproducible in JS ``Number``.)

* **Crash** uses the well-known 52-bit construction (see :func:`crash_point`),
  giving ``P(crash ≥ k) = 99 / (100k − 1)`` → a structural 1 % house edge.

* **Seed rotation:** the user requests rotation → a fresh seed + commitment is
  issued, the *previous* server seed is revealed, and the nonce resets. Every
  past round then verifies against the now-revealed seed.

This module is pure: ``verify(...)`` recomputes any outcome from revealed seeds and
has known-answer tests; the same vectors ship to the frontend.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from dataclasses import dataclass
from typing import Final

from app.domain.errors import FairnessError

SERVER_SEED_BYTES: Final = 32
_UINT32: Final = 2**32


def generate_server_seed() -> str:
    """Return a fresh 64-char hex server seed (32 random bytes)."""
    return secrets.token_hex(SERVER_SEED_BYTES)


def generate_client_seed() -> str:
    """Default client seed if the user hasn't chosen one (they can change it)."""
    return "aurum-" + secrets.token_hex(4)


def seed_commitment(server_seed_hex: str) -> str:
    """``sha256`` commitment published *before* play. Reveals nothing about play."""
    return hashlib.sha256(server_seed_hex.encode("utf-8")).hexdigest()


def verify_commitment(server_seed_hex: str, commitment: str) -> bool:
    return hmac.compare_digest(seed_commitment(server_seed_hex), commitment)


def hmac_sha256(server_seed_hex: str, message: str) -> bytes:
    return hmac.new(
        server_seed_hex.encode("utf-8"), message.encode("utf-8"), hashlib.sha256
    ).digest()


def hmac_sha256_hex(server_seed_hex: str, message: str) -> str:
    return hmac.new(
        server_seed_hex.encode("utf-8"), message.encode("utf-8"), hashlib.sha256
    ).hexdigest()


def _message(client_seed: str, nonce: int, cursor: int) -> str:
    return f"{client_seed}:{nonce}:{cursor}"


def digest(server_seed_hex: str, client_seed: str, nonce: int, cursor: int = 0) -> bytes:
    return hmac_sha256(server_seed_hex, _message(client_seed, nonce, cursor))


def byte_stream(server_seed_hex: str, client_seed: str, nonce: int, count: int) -> bytes:
    """Deterministic ``count``-byte stream, chained over the cursor."""
    if count < 0:
        raise FairnessError("byte count must be non-negative")
    out = bytearray()
    cursor = 0
    while len(out) < count:
        out.extend(digest(server_seed_hex, client_seed, nonce, cursor))
        cursor += 1
    return bytes(out[:count])


def floats(server_seed_hex: str, client_seed: str, nonce: int, count: int) -> list[float]:
    """``count`` uniform floats in ``[0, 1)`` (4 bytes each)."""
    raw = byte_stream(server_seed_hex, client_seed, nonce, count * 4)
    return [int.from_bytes(raw[i * 4 : i * 4 + 4], "big") / _UINT32 for i in range(count)]


def bits(server_seed_hex: str, client_seed: str, nonce: int, count: int) -> list[int]:
    """``count`` independent bits (MSB-first within each byte)."""
    nbytes = (count + 7) // 8
    raw = byte_stream(server_seed_hex, client_seed, nonce, nbytes)
    out: list[int] = []
    for byte in raw:
        for shift in range(7, -1, -1):
            if len(out) >= count:
                return out
            out.append((byte >> shift) & 1)
    return out


# --- crash (special construction) ------------------------------------------
_CRASH_E: Final = 2**52


def crash_point_from_hash(hash_hex: str) -> str:
    """Map a HMAC hex digest to a crash multiplier string with 2 dp.

    ``m = floor((100·e − h) / (e − h)) / 100`` with ``e = 2**52`` and
    ``h`` = the top 52 bits of the digest. Yields ``P(crash ≥ k) = 99/(100k−1)``,
    a 1 % house edge, ``m ∈ [1.00, ∞)``, with ≈1 % mass at exactly ``1.00``.
    """
    h = int(hash_hex[:13], 16)  # 13 hex chars = 52 bits, uniform in [0, e)
    if h == _CRASH_E - 1:  # avoid division by zero at the extreme tail
        h -= 1
    numerator = 100 * _CRASH_E - h
    denominator = _CRASH_E - h
    integer_mult = numerator // denominator  # == floor(100·m)
    whole, frac = divmod(integer_mult, 100)
    return f"{whole}.{frac:02d}"


def crash_point(server_seed_hex: str, round_id: int | str) -> str:
    """Crash multiplier (string, 2 dp) for a round, derived from its server seed."""
    return crash_point_from_hash(hmac_sha256_hex(server_seed_hex, f"crash:{round_id}"))


@dataclass(frozen=True, slots=True)
class SeedPair:
    """The public + private fairness state for a (rotation of a) seed pair."""

    server_seed_hex: str
    server_seed_hash: str
    client_seed: str
    nonce: int = 0

    @classmethod
    def issue(cls, client_seed: str | None = None) -> SeedPair:
        seed = generate_server_seed()
        return cls(
            server_seed_hex=seed,
            server_seed_hash=seed_commitment(seed),
            client_seed=client_seed or generate_client_seed(),
            nonce=0,
        )

    def with_client_seed(self, client_seed: str) -> SeedPair:
        return SeedPair(self.server_seed_hex, self.server_seed_hash, client_seed, self.nonce)

    def next_nonce(self) -> SeedPair:
        return SeedPair(
            self.server_seed_hex, self.server_seed_hash, self.client_seed, self.nonce + 1
        )

"""Tests for the provably-fair core: determinism, commitment, crash distribution."""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from app.domain.fairness import (
    bits,
    byte_stream,
    crash_point,
    crash_point_from_hash,
    floats,
    generate_server_seed,
    seed_commitment,
    verify_commitment,
)

SEED = "1b9f7c2e4a6d8003f5e1c7b9a2d4f60815273948affe0112233445566778899a"
CLIENT = "aurum-player-001"


def test_seed_generation_and_commitment() -> None:
    seed = generate_server_seed()
    assert len(seed) == 64
    commit = seed_commitment(seed)
    assert len(commit) == 64
    assert verify_commitment(seed, commit)
    assert not verify_commitment(seed, "0" * 64)


def test_determinism() -> None:
    assert byte_stream(SEED, CLIENT, 0, 32) == byte_stream(SEED, CLIENT, 0, 32)
    assert floats(SEED, CLIENT, 7, 4) == floats(SEED, CLIENT, 7, 4)
    # different nonce ⇒ different stream
    assert byte_stream(SEED, CLIENT, 0, 32) != byte_stream(SEED, CLIENT, 1, 32)


def test_floats_in_unit_interval() -> None:
    for f in floats(SEED, CLIENT, 0, 200):
        assert 0.0 <= f < 1.0


def test_bits_are_binary() -> None:
    bs = bits(SEED, CLIENT, 0, 100)
    assert len(bs) == 100
    assert set(bs) <= {0, 1}


def test_byte_stream_chaining_length() -> None:
    # 100 bytes spans multiple 32-byte HMAC digests
    assert len(byte_stream(SEED, CLIENT, 0, 100)) == 100


def test_crash_minimum_is_one() -> None:
    # all-zero top bits ⇒ exactly 1.00
    assert crash_point_from_hash("0" * 13 + "f" * 51) == "1.00"


def test_crash_distribution() -> None:
    """P(crash ≥ k) ≈ 99/(100k − 1); ~1% instant-bust mass at 1.00."""
    n = 20000
    points = [Decimal(crash_point(f"round-seed-{i}", 1)) for i in range(n)]
    ge2 = sum(1 for p in points if p >= 2) / n
    assert abs(ge2 - 99 / 199) < 0.02  # ≈ 0.4975
    bust = sum(1 for p in points if p == Decimal("1.00")) / n
    assert abs(bust - 0.01) < 0.005
    assert min(points) >= Decimal("1.00")


def test_primitives_match_vectors(vectors: dict[str, Any]) -> None:
    p = vectors["primitives"]
    assert byte_stream(SEED, CLIENT, 0, 16).hex() == p["byte_stream_nonce0_16"]
    assert floats(SEED, CLIENT, 0, 5) == p["floats_nonce0_5"]
    assert bits(SEED, CLIENT, 0, 16) == p["bits_nonce0_16"]
    for k, expected in p["crash_points"].items():
        assert crash_point(SEED, int(k)) == expected

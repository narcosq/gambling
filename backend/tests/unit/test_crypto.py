"""Tests for the stdlib-only authenticated seed cipher (encrypt-then-MAC)."""

from __future__ import annotations

import base64

import pytest

from app.infrastructure.crypto import SeedCipher

KEY = "unit-test-seed-enc-key"
SEED = "1b9f7c2e4a6d8003f5e1c7b9a2d4f60815273948affe0112233445566778899a"


def test_roundtrip_recovers_plaintext() -> None:
    cipher = SeedCipher(KEY)
    token = cipher.seal(SEED)
    assert token.startswith("v1:")
    assert SEED not in token  # ciphertext does not leak the plaintext
    assert cipher.open(token) == SEED


def test_seal_is_nondeterministic() -> None:
    cipher = SeedCipher(KEY)
    assert cipher.seal(SEED) != cipher.seal(SEED)  # random per-token nonce


def test_open_passes_through_legacy_plaintext() -> None:
    cipher = SeedCipher(KEY)
    # A pre-encryption row stored the bare hex; it must decrypt to itself.
    assert cipher.open(SEED) == SEED


def test_tamper_is_rejected() -> None:
    cipher = SeedCipher(KEY)
    token = cipher.seal(SEED)
    raw = bytearray(base64.urlsafe_b64decode(token.removeprefix("v1:").encode("ascii")))
    raw[-1] ^= 0x01  # flip a tag bit
    tampered = "v1:" + base64.urlsafe_b64encode(bytes(raw)).decode("ascii")
    with pytest.raises(ValueError, match="authentication failed"):
        cipher.open(tampered)


def test_wrong_key_cannot_open() -> None:
    token = SeedCipher(KEY).seal(SEED)
    with pytest.raises(ValueError, match="authentication failed"):
        SeedCipher("a-different-key").open(token)


def test_empty_key_rejected() -> None:
    with pytest.raises(ValueError, match="non-empty key"):
        SeedCipher("")


def test_malformed_token_rejected() -> None:
    with pytest.raises(ValueError, match="malformed seed token"):
        SeedCipher(KEY).open("v1:not!base64!")

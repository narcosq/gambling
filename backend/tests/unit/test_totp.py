"""Tests for the stdlib-only TOTP (RFC 6238) implementation."""

from __future__ import annotations

import base64
import hashlib
import hmac
import struct

import pytest

from app.infrastructure import totp

# Fixed secret + timestamps so the codes are reproducible.
SECRET = totp.generate_secret()
T0 = 1_700_000_000.0
PERIOD = 30


def _reference_code(secret: str, at: float) -> str:
    """Independent HOTP/TOTP reference to cross-check the implementation."""
    key = base64.b32decode(secret + "=" * ((8 - len(secret) % 8) % 8))
    counter = int(at // PERIOD)
    mac = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = mac[-1] & 0x0F
    truncated = struct.unpack(">I", mac[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(truncated % 1_000_000).zfill(6)


def test_generate_secret_is_decodable_base32() -> None:
    secret = totp.generate_secret()
    # 20 raw bytes -> 32 base32 chars (unpadded); must decode cleanly.
    padded = secret + "=" * ((8 - len(secret) % 8) % 8)
    assert len(base64.b32decode(padded)) == 20


def test_code_matches_independent_reference() -> None:
    assert totp.generate_code(SECRET, at=T0) == _reference_code(SECRET, T0)


def test_verify_accepts_current_code() -> None:
    code = totp.generate_code(SECRET, at=T0)
    assert totp.verify(SECRET, code, at=T0) is True


def test_verify_tolerates_one_step_skew() -> None:
    prev_code = totp.generate_code(SECRET, at=T0 - PERIOD)
    next_code = totp.generate_code(SECRET, at=T0 + PERIOD)
    assert totp.verify(SECRET, prev_code, at=T0) is True
    assert totp.verify(SECRET, next_code, at=T0) is True


def test_verify_rejects_two_step_skew() -> None:
    far_code = totp.generate_code(SECRET, at=T0 + 2 * PERIOD)
    assert totp.verify(SECRET, far_code, at=T0) is False


def test_verify_rejects_malformed_codes() -> None:
    assert totp.verify(SECRET, "12345", at=T0) is False  # too short
    assert totp.verify(SECRET, "abcdef", at=T0) is False  # non-numeric
    assert totp.verify(SECRET, "1234567", at=T0) is False  # too long
    assert totp.verify(SECRET, "", at=T0) is False


def test_verify_rejects_a_different_valid_code() -> None:
    # A code valid two windows away must not pass at T0 (exercises the wrong-code path).
    wrong = totp.generate_code(SECRET, at=T0 + 5 * PERIOD)
    assert totp.verify(SECRET, wrong, at=T0) is False


def test_verify_rejects_code_from_other_secret() -> None:
    other = totp.generate_secret()
    code = totp.generate_code(other, at=T0)
    # Astronomically unlikely to collide; assert mismatch.
    assert totp.verify(SECRET, code, at=T0) is False


def test_provisioning_uri_shape() -> None:
    uri = totp.provisioning_uri(SECRET, account="neo", issuer="AURUM")
    assert uri.startswith("otpauth://totp/AURUM%3Aneo?")
    assert f"secret={SECRET}" in uri
    assert "issuer=AURUM" in uri
    assert "digits=6" in uri
    assert "period=30" in uri


@pytest.mark.parametrize("bad", ["not base32 !!!", ""])
def test_verify_handles_bad_secret(bad: str) -> None:
    assert totp.verify(bad, "123456", at=T0) is False

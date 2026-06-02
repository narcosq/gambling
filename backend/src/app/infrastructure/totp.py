"""Stdlib-only TOTP (RFC 6238) for withdrawal two-factor step-up.

We deliberately avoid a third-party dependency (no ``pyotp``). Everything here is
pure Python stdlib (``hmac``, ``hashlib``, ``base64``, ``secrets``, ``struct``,
``time``) and fully typed for ``mypy --strict``.

* Secrets are random 20-byte values, surfaced to the user as a base32 string (the
  shape every authenticator app expects).
* :func:`provisioning_uri` builds the ``otpauth://totp/...`` URI an authenticator
  scans (issuer + account label + secret).
* :func:`verify` checks a candidate code against the current 30-second step and the
  immediately adjacent steps (``+/-1``) to tolerate clock skew, comparing in
  constant time.

The default parameters (SHA-1, 6 digits, 30-second period) are the de-facto
standard accepted by Google Authenticator, Authy, 1Password, etc.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import secrets
import struct
import time
from typing import Final
from urllib.parse import quote, urlencode

_DIGITS: Final = 6
_PERIOD: Final = 30
_SECRET_BYTES: Final = 20  # 160-bit secret (RFC 4226 recommended size)
_DIGEST = hashlib.sha1


def generate_secret() -> str:
    """Return a fresh base32-encoded TOTP secret (no ``=`` padding)."""
    raw = secrets.token_bytes(_SECRET_BYTES)
    return base64.b32encode(raw).decode("ascii").rstrip("=")


def _b32decode(secret: str) -> bytes:
    """Decode a (possibly unpadded, lower/upper-case) base32 secret to bytes."""
    cleaned = secret.strip().replace(" ", "").upper()
    padding = "=" * ((8 - len(cleaned) % 8) % 8)
    return base64.b32decode(cleaned + padding)


def _hotp(secret: str, counter: int) -> str:
    """RFC 4226 HOTP: HMAC-SHA1 of the 8-byte counter, dynamically truncated."""
    key = _b32decode(secret)
    mac = hmac.new(key, struct.pack(">Q", counter), _DIGEST).digest()
    offset = mac[-1] & 0x0F
    truncated = struct.unpack(">I", mac[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(truncated % (10**_DIGITS)).zfill(_DIGITS)


def generate_code(secret: str, *, at: float | None = None) -> str:
    """Current TOTP code for ``secret`` (``at`` is a unix timestamp for testing)."""
    now = time.time() if at is None else at
    counter = int(now // _PERIOD)
    return _hotp(secret, counter)


def verify(secret: str, code: str, *, at: float | None = None, skew: int = 1) -> bool:
    """Verify ``code`` against the current step and ``+/-skew`` adjacent steps.

    Constant-time comparison per candidate. A malformed (non-numeric or wrong
    length) code returns ``False`` rather than raising, so callers can treat any
    falsy result as "invalid second factor".
    """
    candidate = code.strip()
    if len(candidate) != _DIGITS or not candidate.isdigit():
        return False
    try:
        key_ok = bool(_b32decode(secret))
    except (ValueError, binascii.Error):
        return False
    if not key_ok:
        return False
    now = time.time() if at is None else at
    counter = int(now // _PERIOD)
    for step in range(-skew, skew + 1):
        if hmac.compare_digest(_hotp(secret, counter + step), candidate):
            return True
    return False


def provisioning_uri(secret: str, *, account: str, issuer: str) -> str:
    """Build the ``otpauth://totp/...`` URI an authenticator app scans.

    Format per the Key URI spec: ``otpauth://totp/{issuer}:{account}?secret=...``.
    """
    label = quote(f"{issuer}:{account}", safe="")
    params = urlencode(
        {
            "secret": secret,
            "issuer": issuer,
            "algorithm": "SHA1",
            "digits": str(_DIGITS),
            "period": str(_PERIOD),
        }
    )
    return f"otpauth://totp/{label}?{params}"

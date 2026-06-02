"""Stdlib-only authenticated encryption for at-rest secrets (fairness server seeds).

We deliberately avoid a third-party crypto dependency. The construction is a
classic **encrypt-then-MAC**:

* Key derivation: a 64-byte master key is derived from ``AURUM_SEED_ENC_KEY`` via
  ``hashlib.scrypt`` (memory-hard, salted with a fixed application label). It is
  split into an encryption key and a MAC key. Per-token subkeys are then derived
  with an HKDF-SHA256 expand keyed on a random 16-byte nonce, so the same master
  key never reuses a keystream.
* Confidentiality: a SHA-256 **CTR keystream** (``HMAC``-free counter mode using a
  keyed SHA-256 over ``subkey || counter``) is XORed with the plaintext.
* Integrity / authenticity: an ``HMAC-SHA256`` tag over ``version || nonce ||
  ciphertext`` using the MAC subkey, verified in constant time on open.

The token format is ``v1:<base64(nonce || ciphertext || tag)>``. ``open`` accepts a
legacy bare-plaintext value (anything without the ``v1:`` prefix that is not valid
base64 ciphertext) so existing rows migrate transparently — they re-seal on the
next write.

Everything here is pure Python stdlib (``hashlib``, ``hmac``, ``secrets``,
``base64``) and fully typed for ``mypy --strict``.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import secrets
from functools import lru_cache
from typing import Final

_VERSION: Final = "v1"
_VERSION_PREFIX: Final = f"{_VERSION}:"
_NONCE_LEN: Final = 16
_TAG_LEN: Final = 32
_KEY_LEN: Final = 32
# Fixed, public application labels — these are domain separators, not secrets.
_SCRYPT_SALT: Final = b"aurum.seed-enc.v1.scrypt"
_ENC_INFO: Final = b"aurum.seed-enc.v1.enc"
_MAC_INFO: Final = b"aurum.seed-enc.v1.mac"
# scrypt cost parameters (RFC 7914). n must be a power of two; these are a sane
# interactive-grade default that derives in well under a second.
_SCRYPT_N: Final = 2**14
_SCRYPT_R: Final = 8
_SCRYPT_P: Final = 1


def _derive_master(secret: str) -> tuple[bytes, bytes]:
    """Derive (enc_key, mac_key) from the configured secret via scrypt."""
    material = hashlib.scrypt(
        secret.encode("utf-8"),
        salt=_SCRYPT_SALT,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=_KEY_LEN * 2,
    )
    return material[:_KEY_LEN], material[_KEY_LEN:]


def _hkdf_expand(key: bytes, info: bytes, length: int) -> bytes:
    """HKDF-Expand (RFC 5869) over HMAC-SHA256; ``key`` is the already-extracted PRK."""
    out = bytearray()
    block = b""
    counter = 1
    while len(out) < length:
        block = hmac.new(key, block + info + bytes([counter]), hashlib.sha256).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def _ctr_keystream(subkey: bytes, length: int) -> bytes:
    """SHA-256 counter-mode keystream: ``HMAC(subkey, counter_be64)`` blocks."""
    out = bytearray()
    counter = 0
    while len(out) < length:
        out.extend(hmac.new(subkey, counter.to_bytes(8, "big"), hashlib.sha256).digest())
        counter += 1
    return bytes(out[:length])


def _xor(data: bytes, keystream: bytes) -> bytes:
    return bytes(a ^ b for a, b in zip(data, keystream, strict=True))


class SeedCipher:
    """Authenticated, versioned cipher for short at-rest secrets.

    Construct once from the configured key; ``seal``/``open`` are pure and
    thread-safe (no mutable state beyond the derived keys).
    """

    def __init__(self, key: str) -> None:
        if not key:
            raise ValueError("SeedCipher requires a non-empty key")
        self._enc_master, self._mac_master = _derive_master(key)

    def seal(self, plaintext: str) -> str:
        """Encrypt-then-MAC ``plaintext`` into a ``v1:`` token."""
        nonce = _random_nonce()
        enc_sub = _hkdf_expand(self._enc_master, _ENC_INFO + nonce, _KEY_LEN)
        mac_sub = _hkdf_expand(self._mac_master, _MAC_INFO + nonce, _KEY_LEN)
        raw = plaintext.encode("utf-8")
        ciphertext = _xor(raw, _ctr_keystream(enc_sub, len(raw)))
        tag = hmac.new(
            mac_sub, _VERSION.encode("ascii") + nonce + ciphertext, hashlib.sha256
        ).digest()
        token = base64.urlsafe_b64encode(nonce + ciphertext + tag).decode("ascii")
        return _VERSION_PREFIX + token

    def open(self, token: str) -> str:
        """Decrypt a ``v1:`` token, or pass through a legacy bare-plaintext value.

        Backward-compatibility: any value lacking the ``v1:`` prefix is treated as
        an unencrypted legacy seed and returned verbatim (it re-seals on next write).
        """
        if not token.startswith(_VERSION_PREFIX):
            return token
        return self._open_v1(token[len(_VERSION_PREFIX) :])

    def _open_v1(self, body: str) -> str:
        try:
            blob = base64.urlsafe_b64decode(body.encode("ascii"))
        except (ValueError, binascii.Error) as exc:
            raise ValueError("malformed seed token") from exc
        if len(blob) < _NONCE_LEN + _TAG_LEN:
            raise ValueError("seed token too short")
        nonce = blob[:_NONCE_LEN]
        ciphertext = blob[_NONCE_LEN : len(blob) - _TAG_LEN]
        tag = blob[len(blob) - _TAG_LEN :]
        mac_sub = _hkdf_expand(self._mac_master, _MAC_INFO + nonce, _KEY_LEN)
        expected = hmac.new(
            mac_sub, _VERSION.encode("ascii") + nonce + ciphertext, hashlib.sha256
        ).digest()
        if not hmac.compare_digest(expected, tag):
            raise ValueError("seed token authentication failed")
        enc_sub = _hkdf_expand(self._enc_master, _ENC_INFO + nonce, _KEY_LEN)
        plaintext = _xor(ciphertext, _ctr_keystream(enc_sub, len(ciphertext)))
        return plaintext.decode("utf-8")


def _random_nonce() -> bytes:
    return secrets.token_bytes(_NONCE_LEN)


@lru_cache(maxsize=1)
def get_seed_cipher() -> SeedCipher:
    """Process-wide :class:`SeedCipher` keyed from ``AURUM_SEED_ENC_KEY``.

    Cached so the scrypt KDF runs once. Imported lazily inside to avoid a settings
    import cycle and to keep this module dependency-light for unit testing.
    """
    from app.infrastructure.config import get_settings

    return SeedCipher(get_settings().seed_enc_key.get_secret_value())

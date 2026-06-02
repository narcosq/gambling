"""Seed-cipher wiring: the process-wide cipher keyed from settings round-trips.

The bulk of the encrypt-then-MAC behaviour lives in ``test_crypto.py`` (explicit
key). This adds the *wiring* angle: the cached :func:`get_seed_cipher` reads
``AURUM_SEED_ENC_KEY`` from settings and seals/opens a server-seed-shaped value, so
the repositories' default cipher path is exercised end-to-end.
"""

from __future__ import annotations

from app.infrastructure.crypto import SeedCipher, get_seed_cipher

# 64 hex chars — the shape of a fairness server seed stored at rest.
SERVER_SEED = "a3f1" * 16


def test_get_seed_cipher_is_cached_singleton() -> None:
    assert get_seed_cipher() is get_seed_cipher()
    assert isinstance(get_seed_cipher(), SeedCipher)


def test_live_cipher_seals_and_opens_a_server_seed() -> None:
    cipher = get_seed_cipher()
    token = cipher.seal(SERVER_SEED)
    assert token.startswith("v1:")
    assert SERVER_SEED not in token  # ciphertext must not leak the plaintext
    assert cipher.open(token) == SERVER_SEED


def test_live_cipher_passes_through_legacy_plaintext() -> None:
    # A pre-encryption row (bare hex, no v1: prefix) decrypts to itself so existing
    # seeds migrate transparently and re-seal on the next write.
    assert get_seed_cipher().open(SERVER_SEED) == SERVER_SEED


def test_two_tokens_differ_but_both_open() -> None:
    cipher = get_seed_cipher()
    t1, t2 = cipher.seal(SERVER_SEED), cipher.seal(SERVER_SEED)
    assert t1 != t2  # random per-token nonce
    assert cipher.open(t1) == cipher.open(t2) == SERVER_SEED

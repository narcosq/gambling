"""Tests for JWT tokens and Telegram initData validation (strict + dev-lenient)."""

from __future__ import annotations

import hashlib
import hmac
import json
import time
from urllib.parse import urlencode

import pytest

from app.domain.errors import AuthError
from app.infrastructure.config import Settings
from app.infrastructure.security import (
    JWTTokenService,
    SystemClock,
    TelegramInitDataValidator,
)

BOT_TOKEN = "123456:test-bot-token"


def _signed_init_data(token: str, user: dict[str, object], auth_date: int | None = None) -> str:
    fields = {
        "user": json.dumps(user, separators=(",", ":")),
        "auth_date": str(auth_date if auth_date is not None else int(time.time())),
        "query_id": "AAEtest",
    }
    data_check_string = "\n".join(f"{k}={fields[k]}" for k in sorted(fields))
    secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    fields["hash"] = hmac.new(secret, data_check_string.encode(), hashlib.sha256).hexdigest()
    return urlencode(fields)


def _prod_settings() -> Settings:
    return Settings(env="prod", telegram_bot_token=BOT_TOKEN)


def test_jwt_roundtrip() -> None:
    tokens = JWTTokenService(Settings(env="test"))
    access = tokens.issue_access(42)
    claims = tokens.decode(access)
    assert claims["sub"] == "42" and claims["type"] == "access"
    refresh = tokens.issue_refresh(42, "sid-1")
    rclaims = tokens.decode(refresh)
    assert rclaims["type"] == "refresh" and rclaims["sid"] == "sid-1"


def test_jwt_rejects_garbage() -> None:
    tokens = JWTTokenService(Settings(env="test"))
    with pytest.raises(AuthError):
        tokens.decode("not.a.jwt")


def test_initdata_strict_valid() -> None:
    validator = TelegramInitDataValidator(_prod_settings(), SystemClock())
    init_data = _signed_init_data(BOT_TOKEN, {"id": 777, "username": "neo"})
    identity = validator.validate(init_data)
    assert identity.telegram_id == 777 and identity.username == "neo"
    assert validator.verify_signature(init_data)


def test_initdata_strict_rejects_bad_hash() -> None:
    validator = TelegramInitDataValidator(_prod_settings(), SystemClock())
    tampered = _signed_init_data(BOT_TOKEN, {"id": 777}).replace("hash=", "hash=dead")
    with pytest.raises(AuthError):
        validator.validate(tampered)


def test_initdata_strict_rejects_stale() -> None:
    validator = TelegramInitDataValidator(_prod_settings(), SystemClock())
    stale = _signed_init_data(BOT_TOKEN, {"id": 777}, auth_date=1700000000)
    with pytest.raises(AuthError):
        validator.validate(stale)


def test_initdata_dev_shorthand() -> None:
    validator = TelegramInitDataValidator(Settings(env="local"), SystemClock())
    identity = validator.validate("dev:555:neo")
    assert identity.telegram_id == 555 and identity.username == "neo"


def test_initdata_dev_accepts_unsigned_mock() -> None:
    # the Mini App's browser-dev mock carries a placeholder hash; dev mode accepts it
    validator = TelegramInitDataValidator(Settings(env="local"), SystemClock())
    mock = (
        "user=%7B%22id%22%3A100100100%2C%22username%22%3A%22aria_w%22%7D"
        "&auth_date=1700000000&hash=devmockhash"
    )
    identity = validator.validate(mock)
    assert identity.telegram_id == 100100100

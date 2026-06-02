"""Security infrastructure: system clock, JWT tokens, Telegram initData validation."""

from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import time
from datetime import UTC, datetime
from typing import Any
from urllib.parse import parse_qsl

import jwt

from app.application.ports import TelegramIdentity
from app.domain.errors import AuthError
from app.infrastructure.config import Settings


class SystemClock:
    def now(self) -> datetime:
        return datetime.now(UTC)


class JWTTokenService:
    def __init__(self, settings: Settings) -> None:
        self._secret = settings.jwt_secret.get_secret_value()
        self._alg = settings.jwt_algorithm
        self._access_ttl = settings.access_token_ttl_seconds
        self._refresh_ttl = settings.refresh_token_ttl_seconds

    def issue_access(self, user_id: int) -> str:
        now = int(time.time())
        return jwt.encode(
            {"sub": str(user_id), "type": "access", "iat": now, "exp": now + self._access_ttl},
            self._secret,
            algorithm=self._alg,
        )

    def issue_refresh(self, user_id: int, session_id: str) -> str:
        now = int(time.time())
        return jwt.encode(
            {
                "sub": str(user_id),
                "sid": session_id,
                "type": "refresh",
                "iat": now,
                "exp": now + self._refresh_ttl,
            },
            self._secret,
            algorithm=self._alg,
        )

    def decode(self, token: str) -> dict[str, Any]:
        try:
            return jwt.decode(token, self._secret, algorithms=[self._alg])
        except jwt.PyJWTError as exc:
            raise AuthError("invalid or expired token") from exc


class TelegramInitDataValidator:
    """Validate Telegram ``initData`` per the WebApp spec.

    ``secret = HMAC_SHA256(key="WebAppData", msg=bot_token)`` then
    ``hash == HMAC_SHA256(key=secret, msg=data_check_string)``, with an ``auth_date``
    freshness window. A dev bypass (``dev:<telegram_id>:<username>``) is accepted only
    when ``allow_insecure_telegram_auth`` is set (never in prod).
    """

    def __init__(self, settings: Settings, clock: SystemClock) -> None:
        self._bot_token = settings.telegram_bot_token.get_secret_value()
        self._max_age = settings.initdata_max_age_seconds
        self._allow_insecure = settings.allow_insecure_telegram_auth and not settings.is_prod
        self._clock = clock

    def validate(self, init_data: str) -> TelegramIdentity:
        if self._allow_insecure and init_data.startswith("dev:"):
            return self._parse_dev(init_data)

        pairs = dict(parse_qsl(init_data, strict_parsing=False))
        received_hash = pairs.pop("hash", None)

        # In prod, enforce the full Telegram spec: HMAC signature + freshness.
        # In dev/local (allow_insecure), accept any well-formed payload so the
        # Mini App's browser-dev mock works without a real bot signature.
        if not self._allow_insecure:
            if not received_hash:
                raise AuthError("initData missing hash")
            data_check_string = "\n".join(f"{k}={pairs[k]}" for k in sorted(pairs))
            secret_key = hmac.new(b"WebAppData", self._bot_token.encode(), hashlib.sha256).digest()
            computed = hmac.new(secret_key, data_check_string.encode(), hashlib.sha256).hexdigest()
            if not hmac.compare_digest(computed, received_hash):
                raise AuthError("initData signature mismatch")
            auth_date = int(pairs.get("auth_date", "0"))
            if self._max_age and (int(time.time()) - auth_date) > self._max_age:
                raise AuthError("initData is stale")

        user_raw = pairs.get("user")
        if not user_raw:
            raise AuthError("initData missing user")
        user = json.loads(user_raw)
        return TelegramIdentity(
            telegram_id=int(user["id"]),
            username=user.get("username"),
            first_name=user.get("first_name"),
            start_param=pairs.get("start_param"),
        )

    def verify_signature(self, init_data: str) -> bool:
        """Strict HMAC check, independent of the dev bypass (used by tests)."""
        pairs = dict(parse_qsl(init_data, strict_parsing=False))
        received_hash = pairs.pop("hash", None)
        if not received_hash:
            return False
        data_check_string = "\n".join(f"{k}={pairs[k]}" for k in sorted(pairs))
        secret_key = hmac.new(b"WebAppData", self._bot_token.encode(), hashlib.sha256).digest()
        computed = hmac.new(secret_key, data_check_string.encode(), hashlib.sha256).hexdigest()
        return hmac.compare_digest(computed, received_hash)

    def _parse_dev(self, init_data: str) -> TelegramIdentity:
        parts = init_data.split(":")
        tid = int(parts[1]) if len(parts) > 1 and parts[1] else secrets.randbelow(10**9)
        username = parts[2] if len(parts) > 2 else f"dev_{tid}"
        start_param = parts[3] if len(parts) > 3 else None
        return TelegramIdentity(
            telegram_id=tid, username=username, first_name=username, start_param=start_param
        )

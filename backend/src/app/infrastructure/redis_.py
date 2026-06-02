"""Redis adapters: idempotency cache, rate limiter, session store, pub/sub.

Used for the crash engine fan-out, the HTTP idempotency middleware, per-user/IP
rate limiting, and revocable refresh sessions.
"""

from __future__ import annotations

import secrets
import time
from collections.abc import Awaitable
from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Any, cast

import redis.asyncio as aioredis

from app.application.ports import OperatorConfig, SessionActivity


def make_redis(url: str) -> aioredis.Redis:
    # redis-py's from_url is not fully typed; the result is a decode_responses client.
    client: aioredis.Redis = aioredis.from_url(  # type: ignore[no-untyped-call]
        url, encoding="utf-8", decode_responses=True
    )
    return client


class RedisIdempotencyStore:
    def __init__(self, client: aioredis.Redis) -> None:
        self._r = client

    async def get(self, scope: str, key: str) -> str | None:
        val = await self._r.get(f"idem:{scope}:{key}")
        return val if val is None else str(val)

    async def put(self, scope: str, key: str, response: str, ttl: int) -> None:
        await self._r.set(f"idem:{scope}:{key}", response, ex=ttl, nx=True)


class RedisCursorStore:
    """Durable integer cursor for incremental pollers (e.g. the deposit watcher's
    ``since_lt``). Backed by a single Redis string key per cursor."""

    def __init__(self, client: aioredis.Redis) -> None:
        self._r = client

    async def get_int(self, key: str) -> int | None:
        val = await self._r.get(f"cursor:{key}")
        if val is None:
            return None
        try:
            return int(val)
        except (TypeError, ValueError):
            return None

    async def set_int(self, key: str, value: int) -> None:
        await self._r.set(f"cursor:{key}", str(value))


class RedisRateLimiter:
    """Fixed-window counter per key — cheap and good enough for abuse control."""

    def __init__(self, client: aioredis.Redis) -> None:
        self._r = client

    async def allow(self, key: str, limit: int, window_seconds: int) -> bool:
        bucket = int(time.time()) // window_seconds
        redis_key = f"rl:{key}:{bucket}"
        current = await self._r.incr(redis_key)
        if current == 1:
            await self._r.expire(redis_key, window_seconds)
        return int(current) <= limit

    async def allow_ip(self, scope: str, ip: str, limit: int, window_seconds: int) -> bool:
        """Convenience wrapper for per-IP buckets, namespaced by ``scope``.

        Keeps IP-keyed limits from colliding with per-user limits sharing a scope.
        """
        return await self.allow(f"{scope}:ip:{ip}", limit, window_seconds)


class RedisOperatorConfig:
    """Operator runtime controls in Redis: game kill switches, limit overrides, and
    the withdrawals circuit-breaker.

    * ``aurum:game_disabled`` — a SET of disabled game names.
    * ``aurum:limits`` — a HASH of ``name -> decimal string`` global overrides.
    * ``aurum:withdrawals_halted`` — a string flag (present == halted) carrying the
      trip reason. Set by reconciliation on ledger drift / custody mismatch; cleared
      only by an operator via the admin API.

    Every read is fail-open: a backing-store error surfaces as "enabled / not
    halted" so a Redis blip can neither take the product offline nor *silently*
    keep the breaker engaged — the loud failure path is the reconciliation worker
    re-tripping it on the next pass.
    """

    _GAMES_KEY = "aurum:game_disabled"
    _LIMITS_KEY = "aurum:limits"
    _HALT_KEY = "aurum:withdrawals_halted"
    _ALLOWED_LIMITS = ("min_bet", "max_bet", "max_withdrawal")

    def __init__(self, client: aioredis.Redis) -> None:
        self._r = client

    async def is_game_enabled(self, game: str) -> bool:
        try:
            member = await cast("Awaitable[int]", self._r.sismember(self._GAMES_KEY, game))
            return not bool(member)
        except Exception:
            return True  # fail-open

    async def set_game_enabled(self, game: str, enabled: bool) -> bool:
        if enabled:
            await cast("Awaitable[int]", self._r.srem(self._GAMES_KEY, game))
        else:
            await cast("Awaitable[int]", self._r.sadd(self._GAMES_KEY, game))
        return enabled

    async def _disabled_games(self) -> tuple[str, ...]:
        members = await cast("Awaitable[set[str]]", self._r.smembers(self._GAMES_KEY))
        return tuple(sorted(str(m) for m in members))

    async def set_limit(self, name: str, value: Decimal | None) -> None:
        if name not in self._ALLOWED_LIMITS:
            raise ValueError(f"unknown limit override: {name}")
        if value is None:
            await cast("Awaitable[int]", self._r.hdel(self._LIMITS_KEY, name))
        else:
            await cast("Awaitable[int]", self._r.hset(self._LIMITS_KEY, name, str(value)))

    async def get_limits(self) -> dict[str, Decimal]:
        raw = await cast("Awaitable[dict[str, str]]", self._r.hgetall(self._LIMITS_KEY))
        out: dict[str, Decimal] = {}
        for key, val in raw.items():
            try:
                out[str(key)] = Decimal(str(val))
            except (InvalidOperation, ValueError):
                continue
        return out

    async def halt_withdrawals(self, reason: str) -> None:
        await self._r.set(self._HALT_KEY, reason or "halted")

    async def clear_withdrawals_halt(self) -> None:
        await self._r.delete(self._HALT_KEY)

    async def withdrawals_halted(self) -> bool:
        try:
            return bool(await self._r.exists(self._HALT_KEY))
        except Exception:
            return False  # fail-open: do not wedge withdrawals on a Redis blip

    async def get_config(self) -> OperatorConfig:
        return OperatorConfig(
            disabled_games=await self._disabled_games(),
            limits=await self.get_limits(),
            withdrawals_halted=await self.withdrawals_halted(),
        )


class RedisSessionStore:
    def __init__(self, client: aioredis.Redis) -> None:
        self._r = client

    async def create(self, user_id: int, ttl: int) -> str:
        sid = secrets.token_urlsafe(24)
        await self._r.set(f"sess:{user_id}:{sid}", "1", ex=ttl)
        return sid

    async def is_valid(self, user_id: int, session_id: str) -> bool:
        return bool(await self._r.exists(f"sess:{user_id}:{session_id}"))

    async def revoke(self, user_id: int, session_id: str) -> None:
        await self._r.delete(f"sess:{user_id}:{session_id}")


class RedisSessionActivityStore:
    """Responsible-gaming session-time tracker (continuous play windows + reminders).

    State per user lives in a small Redis hash ``rg:session:{user_id}`` with three
    epoch-second fields: ``start`` (session began), ``last`` (last activity), and
    ``reminder`` (last reality-check sent). A sorted set ``rg:session:active`` indexes
    live users by ``last`` so the reality-check worker can scan without ``KEYS``.

    A gap of ``idle_timeout`` seconds between activities ends a session: the next
    ``touch`` resets ``start`` (and ``reminder``) to *now*. ``max_minutes`` caps how
    long a single session is allowed to keep accruing (guards a stuck timestamp).
    """

    _ACTIVE_KEY = "rg:session:active"

    def __init__(
        self,
        client: aioredis.Redis,
        *,
        idle_timeout: int,
        max_minutes: int,
    ) -> None:
        self._r = client
        self._idle = idle_timeout
        self._max_minutes = max_minutes

    @staticmethod
    def _key(user_id: int) -> str:
        return f"rg:session:{user_id}"

    async def _hgetall(self, key: str) -> dict[str, str]:
        # redis-py types hash/zset commands as ``Awaitable[T] | T``; in async mode
        # the result is always awaitable. Narrow it for mypy --strict.
        return await cast("Awaitable[dict[str, str]]", self._r.hgetall(key))

    async def touch(self, user_id: int, now: datetime) -> None:
        ts = int(now.timestamp())
        key = self._key(user_id)
        raw = await self._hgetall(key)
        last = _parse_int(raw.get("last"))
        # Continuous if the prior activity is within the idle window; else restart.
        if last is not None and ts - last <= self._idle:
            start = _parse_int(raw.get("start")) or ts
            reminder = _parse_int(raw.get("reminder")) or start
        else:
            start, reminder = ts, ts
        ttl = self._idle + 60
        mapping = {"start": str(start), "last": str(ts), "reminder": str(reminder)}
        await cast("Awaitable[int]", self._r.hset(key, mapping=mapping))
        await self._r.expire(key, ttl)
        await cast("Awaitable[int]", self._r.zadd(self._ACTIVE_KEY, {str(user_id): ts}))

    async def session_minutes(self, user_id: int, now: datetime) -> int:
        ts = int(now.timestamp())
        raw = await self._hgetall(self._key(user_id))
        return self._minutes(raw, ts)

    async def active_sessions(self, now: datetime) -> list[SessionActivity]:
        ts = int(now.timestamp())
        cutoff = ts - self._idle
        # Drop users idle past the timeout, then read the survivors.
        await cast("Awaitable[int]", self._r.zremrangebyscore(self._ACTIVE_KEY, "-inf", cutoff))
        ids = await cast("Awaitable[list[str]]", self._r.zrange(self._ACTIVE_KEY, 0, -1))
        out: list[SessionActivity] = []
        for raw_id in ids:
            user_id = _parse_int(raw_id)
            if user_id is None:
                continue
            raw = await self._hgetall(self._key(user_id))
            last = _parse_int(raw.get("last"))
            if last is None or ts - last > self._idle:
                continue
            reminder = _parse_int(raw.get("reminder")) or _parse_int(raw.get("start")) or last
            out.append(
                SessionActivity(
                    user_id=user_id,
                    minutes=self._minutes(raw, ts),
                    minutes_since_reminder=max(0, (ts - reminder) // 60),
                )
            )
        return out

    async def mark_reality_check(self, user_id: int, now: datetime) -> None:
        ts = int(now.timestamp())
        await cast("Awaitable[int]", self._r.hset(self._key(user_id), "reminder", str(ts)))

    def _minutes(self, raw: dict[str, Any], now_ts: int) -> int:
        start = _parse_int(raw.get("start"))
        last = _parse_int(raw.get("last"))
        if start is None or last is None or now_ts - last > self._idle:
            return 0
        return min(max(0, (now_ts - start) // 60), self._max_minutes)


def _parse_int(value: Any) -> int | None:
    if value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


class _PubSubIterator:
    def __init__(self, pubsub: Any) -> None:
        self._ps = pubsub

    def __aiter__(self) -> _PubSubIterator:
        return self

    async def __anext__(self) -> str:
        while True:
            msg = await self._ps.get_message(ignore_subscribe_messages=True, timeout=1.0)
            if msg is not None and msg.get("type") == "message":
                return str(msg["data"])

    async def aclose(self) -> None:
        await self._ps.aclose()


class RedisPubSub:
    def __init__(self, client: aioredis.Redis) -> None:
        self._r = client

    async def publish(self, channel: str, message: str) -> None:
        await self._r.publish(channel, message)

    def subscribe(self, channel: str) -> _PubSubIterator:
        pubsub = self._r.pubsub()
        # subscription is lazily activated on first read via psubscribe coroutine
        return _PubSubIterator(_LazySub(pubsub, channel))


class _LazySub:
    """Subscribes on first ``get_message`` so ``subscribe`` can stay synchronous."""

    def __init__(self, pubsub: Any, channel: str) -> None:
        self._ps = pubsub
        self._channel = channel
        self._subscribed = False

    async def get_message(self, **kw: Any) -> Any:
        if not self._subscribed:
            await self._ps.subscribe(self._channel)
            self._subscribed = True
        return await self._ps.get_message(**kw)

    async def aclose(self) -> None:
        if self._subscribed:
            await self._ps.unsubscribe(self._channel)
        await self._ps.aclose()

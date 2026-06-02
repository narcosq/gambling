"""Redis adapters: idempotency cache, rate limiter, session store, pub/sub.

Used for the crash engine fan-out, the HTTP idempotency middleware, per-user/IP
rate limiting, and revocable refresh sessions.
"""

from __future__ import annotations

import secrets
import time
from typing import Any

import redis.asyncio as aioredis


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

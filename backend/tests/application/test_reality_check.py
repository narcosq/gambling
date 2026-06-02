"""Tests for reality-check plumbing: notification formatting + reminder bookkeeping."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from tests.fakes import FakeSessionActivityStore

pytestmark = pytest.mark.asyncio
NOW = datetime(2026, 6, 2, 12, 0, tzinfo=UTC)


async def _play_for(store: FakeSessionActivityStore, user_id: int, *, minutes: int) -> datetime:
    """Touch every 10 minutes so the session stays continuous (within the idle gap)."""
    t = NOW
    await store.touch(user_id, t)
    for _ in range(0, minutes, 10):
        t = t + timedelta(minutes=10)
        await store.touch(user_id, t)
    return t


async def test_active_sessions_surfaces_due_reminder() -> None:
    store = FakeSessionActivityStore(idle_timeout=1800, max_minutes=24 * 60)
    # play continuously for 60 minutes; still active and overdue for a reality check
    later = await _play_for(store, 1, minutes=60)
    sessions = await store.active_sessions(later)
    assert len(sessions) == 1
    assert sessions[0].user_id == 1
    assert sessions[0].minutes == 60
    assert sessions[0].minutes_since_reminder == 60


async def test_mark_reality_check_resets_reminder_clock() -> None:
    store = FakeSessionActivityStore(idle_timeout=1800, max_minutes=24 * 60)
    later = await _play_for(store, 1, minutes=60)
    await store.mark_reality_check(1, later)
    sessions = await store.active_sessions(later)
    # session length still accrues, but the reminder clock was just reset
    assert sessions[0].minutes == 60
    assert sessions[0].minutes_since_reminder == 0


async def test_idle_user_drops_out_of_active_sessions() -> None:
    store = FakeSessionActivityStore(idle_timeout=1800, max_minutes=24 * 60)
    await store.touch(1, NOW)
    way_later = NOW + timedelta(hours=2)  # past the 30-min idle timeout
    assert await store.active_sessions(way_later) == []
    assert await store.session_minutes(1, way_later) == 0

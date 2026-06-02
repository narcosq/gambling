"""Tests for the outbox notification formatter (pure)."""

from __future__ import annotations

from app.presentation.worker.workers import _format_notification


def test_format_reality_check_notification() -> None:
    text = _format_notification("reality_check", {"session_minutes": 65, "net_pnl": "-12.50"})
    assert text is not None
    assert "65" in text and "-12.50" in text


def test_format_unknown_event_returns_none() -> None:
    assert _format_notification("nope", {}) is None

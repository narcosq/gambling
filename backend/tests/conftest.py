"""Shared pytest fixtures and helpers."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, cast

import pytest

VECTORS_PATH = Path(__file__).parent / "data" / "fairness_vectors.json"


@pytest.fixture(scope="session")
def vectors() -> dict[str, Any]:
    return cast("dict[str, Any]", json.loads(VECTORS_PATH.read_text(encoding="utf-8")))

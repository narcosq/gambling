"""TON chain access behind a port. Fake adapter for tests/local, TON Center for testnet."""

from __future__ import annotations

from app.application.ports import TonPort
from app.infrastructure.config import Settings


def make_ton_port(settings: Settings) -> TonPort:
    if settings.ton_network == "fake":
        from app.infrastructure.ton.fake import FakeTonAdapter

        return FakeTonAdapter(settings)
    from app.infrastructure.ton.toncenter import TonCenterAdapter

    return TonCenterAdapter(settings)

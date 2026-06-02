"""Reconciliation circuit-breaker: ledger drift / custody mismatch trips withdrawals.

Exercises the worker's pure-ish helpers against a fake container so we never spin the
infinite worker loop. Also covers the on-chain custody compare on the real-adapter
path and the fail-open behaviour on a fake adapter / RPC blip.
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any, cast

import pytest

from app.domain.money import Currency, Money
from app.infrastructure.config import Settings
from app.infrastructure.container import Container
from app.presentation.worker import workers

pytestmark = pytest.mark.asyncio
USDT = Currency.USDT


class _FakeOperatorConfig:
    def __init__(self) -> None:
        self.reason: str | None = None

    async def halt_withdrawals(self, reason: str) -> None:
        self.reason = reason

    async def withdrawals_halted(self) -> bool:
        return self.reason is not None


class _FakeTon:
    def __init__(self, balance: Money | None = None, raises: bool = False) -> None:
        self._balance = balance
        self._raises = raises

    async def hot_wallet_balance(self) -> Money:
        if self._raises:
            raise RuntimeError("rpc down")
        assert self._balance is not None
        return self._balance


def _container(*, network: str = "fake", ton: Any = None) -> tuple[Container, _FakeOperatorConfig]:
    # A structural stand-in for the worker helpers (they touch only these attrs).
    cfg = _FakeOperatorConfig()
    ns = SimpleNamespace(
        settings=Settings(env="test", ton_network=network),
        operator_config=cfg,
        ton=ton,
    )
    return cast("Container", ns), cfg


async def test_ledger_drift_trips_breaker() -> None:
    c, cfg = _container()
    balances = {"total": Money.of("0.000000000000000005", USDT)}
    await workers._check_reconciliation(c, balances)
    assert cfg.reason is not None
    assert cfg.reason.startswith("ledger_drift")


async def test_conserved_ledger_on_fake_does_not_trip() -> None:
    c, cfg = _container()
    balances = {"total": Money.zero(USDT), "house": Money.of("100", USDT)}
    await workers._check_reconciliation(c, balances)
    assert cfg.reason is None


async def test_custody_shortfall_trips_on_real_adapter() -> None:
    ton = _FakeTon(balance=Money.of("50", USDT))
    c, cfg = _container(network="testnet", ton=ton)
    # Ledger says custody should hold 100, chain only holds 50 -> breach.
    balances = {"total": Money.zero(USDT), "hot_wallet": Money.of("100", USDT)}
    await workers._check_reconciliation(c, balances)
    assert cfg.reason == "custody_mismatch"


async def test_custody_covered_on_real_adapter_does_not_trip() -> None:
    ton = _FakeTon(balance=Money.of("150", USDT))
    c, cfg = _container(network="testnet", ton=ton)
    balances = {"total": Money.zero(USDT), "hot_wallet": Money.of("100", USDT)}
    await workers._check_reconciliation(c, balances)
    assert cfg.reason is None


async def test_custody_rpc_failure_is_fail_open() -> None:
    ton = _FakeTon(raises=True)
    c, cfg = _container(network="testnet", ton=ton)
    balances = {"total": Money.zero(USDT), "hot_wallet": Money.of("100", USDT)}
    await workers._check_reconciliation(c, balances)
    # Inconclusive RPC must NOT trip the breaker.
    assert cfg.reason is None


async def test_fake_adapter_skips_custody_check() -> None:
    c, cfg = _container(network="fake", ton=_FakeTon(raises=True))
    balances = {"total": Money.zero(USDT), "hot_wallet": Money.of("100", USDT)}
    await workers._check_reconciliation(c, balances)
    assert cfg.reason is None


async def test_withdrawals_halted_helper() -> None:
    c, cfg = _container()
    assert await workers._withdrawals_halted(c) is False
    await cfg.halt_withdrawals("x")
    assert await workers._withdrawals_halted(c) is True

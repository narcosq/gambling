"""Deposit-watcher tick: incremental ``since_lt`` cursor + orphan sweep.

Drives the watcher's single-tick body (:func:`_watch_deposits_once`) against the
in-memory fakes plus a fake cursor store, so the logical-time cursor advancement —
the watcher only asks the chain for transfers newer than the last ``lt`` seen, and
persists the max across ticks — is asserted without spinning the infinite loop.

Also confirms the tick threads through to orphan handling: a detected-but-stuck
deposit ages out to ORPHANED on a later tick once it is past the grace window.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from types import SimpleNamespace
from typing import cast

import pytest

from app.application.ports import IncomingTransfer
from app.domain.entities import DepositStatus
from app.domain.money import Currency, Money
from app.infrastructure.container import Container
from app.presentation.worker.workers import _DEPOSIT_CURSOR_KEY, _watch_deposits_once

pytestmark = pytest.mark.asyncio
USDT = Currency.USDT


class _FakeCursorStore:
    """In-memory durable integer cursor (mirrors RedisCursorStore semantics)."""

    def __init__(self) -> None:
        self._v: dict[str, int] = {}

    async def get_int(self, key: str) -> int | None:
        return self._v.get(key)

    async def set_int(self, key: str, value: int) -> None:
        self._v[key] = value


class _LtTon:
    """TonPort stand-in that records the ``since_lt`` it was last asked for and only
    returns transfers strictly newer than that cursor (like a real toncenter scan)."""

    def __init__(self) -> None:
        self._all: list[IncomingTransfer] = []
        self._confs: dict[str, int] = {}
        self.seen_since_lt: list[int | None] = []

    def queue(self, *, memo: str, amount: str, lt: int, confirmations: int) -> str:
        tx = f"in-{lt}"
        self._all.append(
            IncomingTransfer(
                tx_hash=tx,
                amount=Money.of(amount, USDT),
                memo=memo,
                confirmations=confirmations,
                sender="EQsender",
                lt=lt,
            )
        )
        self._confs[tx] = confirmations
        return tx

    async def list_incoming_jetton_transfers(self, since_lt: int | None) -> list[IncomingTransfer]:
        self.seen_since_lt.append(since_lt)
        if since_lt is None:
            return list(self._all)
        return [t for t in self._all if t.lt is not None and t.lt > since_lt]

    async def confirmations(self, tx_hash: str) -> int:
        return self._confs.get(tx_hash, 0)


def _shim(wiring: SimpleNamespace, ton: _LtTon, cursors: _FakeCursorStore) -> Container:
    ns = SimpleNamespace(
        cursors=cursors,
        ton=ton,
        deposits=wiring.deposits,
        settings=wiring.settings,
        clock=wiring.clock,
        uow_factory=wiring.uowf,
        operator_config=wiring.operator_config,
    )
    return cast("Container", ns)


async def test_cursor_advances_and_filters_incremental(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    confs = wiring.settings.deposit_confirmations
    ton = _LtTon()
    cursors = _FakeCursorStore()
    # Rebind the deposits service to the lt-aware ton so poll_confirmations agrees.
    wiring.deposits._ton = ton
    container = _shim(wiring, ton, cursors)

    ton.queue(memo=f"AURUM-{uid}", amount="200", lt=100, confirmations=confs)
    ton.queue(memo=f"AURUM-{uid}", amount="300", lt=250, confirmations=confs)

    await _watch_deposits_once(container)

    # first tick scanned from the start (None) and persisted the max lt seen
    assert ton.seen_since_lt[0] is None
    assert await cursors.get_int(_DEPOSIT_CURSOR_KEY) == 250
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("600", USDT)  # 100 bonus + 200 + 300

    # a newer transfer arrives; the next tick scans only from the persisted cursor
    ton.queue(memo=f"AURUM-{uid}", amount="50", lt=400, confirmations=confs)
    await _watch_deposits_once(container)
    assert ton.seen_since_lt[-1] == 250  # incremental, not a full re-scan
    assert await cursors.get_int(_DEPOSIT_CURSOR_KEY) == 400
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("650", USDT)


async def test_cursor_unchanged_when_no_new_transfers(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    ton = _LtTon()
    cursors = _FakeCursorStore()
    wiring.deposits._ton = ton
    container = _shim(wiring, ton, cursors)
    ton.queue(memo=f"AURUM-{uid}", amount="200", lt=100, confirmations=0)

    await _watch_deposits_once(container)
    assert await cursors.get_int(_DEPOSIT_CURSOR_KEY) == 100
    # second tick: nothing newer than lt=100 -> cursor stays put, no crash
    await _watch_deposits_once(container)
    assert await cursors.get_int(_DEPOSIT_CURSOR_KEY) == 100


async def test_watcher_tick_sweeps_orphan_after_grace(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    ton = _LtTon()
    cursors = _FakeCursorStore()
    wiring.deposits._ton = ton
    container = _shim(wiring, ton, cursors)
    # detected but stuck under-confirmed
    ton.queue(memo=f"AURUM-{uid}", amount="200", lt=10, confirmations=0)
    await _watch_deposits_once(container)
    async with wiring.uowf() as uow:
        rows = await uow.deposits.list_for_user(uid, 10)
    assert any(r.status == DepositStatus.DETECTED.value for r in rows)

    # drain the chain so it can no longer be confirmed, age past the grace window
    ton._all.clear()
    ton._confs.clear()
    wiring.clock.advance(seconds=wiring.settings.deposit_orphan_grace_seconds + 1)

    await _watch_deposits_once(container)
    async with wiring.uowf() as uow:
        rows = await uow.deposits.list_for_user(uid, 10)
    assert any(r.status == DepositStatus.ORPHANED.value for r in rows)
    # no funds moved: only the signup bonus remains
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("100", USDT)

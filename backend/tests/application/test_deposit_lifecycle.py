"""Deposit & withdrawal lifecycle hardening tests.

Covers the Step-2 additions: incremental confirmation polling, reorg/orphan
sweeping, the responsible-gaming deposit-limit hold (FLAGGED, never lost), and the
two-phase withdrawal (BROADCAST → confirmer → CONFIRMED, with a timeout refund).
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from types import SimpleNamespace

import pytest

from app.domain.entities import DepositStatus, WithdrawalStatus
from app.domain.money import Currency, Money
from app.domain.responsible_gaming import RGLimits
from app.presentation.worker.workers import _confirm_one, _process_one
from tests.application.test_wallet_uc import _ContainerShim

pytestmark = pytest.mark.asyncio
USDT = Currency.USDT
VALID_ADDR = "EQ" + "A" * 46


async def _ingest_all(wiring: SimpleNamespace) -> str:
    status = "ignored"
    for t in await wiring.ton.list_incoming_jetton_transfers(None):
        status = await wiring.deposits.ingest_transfer(t)
    return status


async def test_under_confirmed_then_polled_to_credit(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    tx = wiring.ton.queue_deposit(memo=f"AURUM-{uid}", amount="200", confirmations=1)
    assert await _ingest_all(wiring) == "pending"
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("100", USDT)  # only the bonus, deposit still pending

    # confirmations advance on-chain; poll_confirmations credits without re-ingest
    wiring.ton.advance_confirmations(tx, wiring.settings.deposit_confirmations)
    credited = await wiring.deposits.poll_confirmations()
    assert credited == 1
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("300", USDT)  # 100 bonus + 200 deposit

    # idempotent: a second poll credits nothing further
    assert await wiring.deposits.poll_confirmations() == 0
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("300", USDT)


async def test_rg_deposit_limit_holds_credit_as_flagged(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    async with wiring.uowf() as uow:
        await uow.rg.set_limits(uid, RGLimits(deposit_daily=Money.of("100", USDT)))
        await uow.commit()

    confs = wiring.settings.deposit_confirmations
    wiring.ton.queue_deposit(memo=f"AURUM-{uid}", amount="500", confirmations=confs)
    assert await _ingest_all(wiring) == "flagged"

    # funds are NOT credited (held), and NOT lost — the deposit row is FLAGGED
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("100", USDT)  # bonus only
    async with wiring.uowf() as uow:
        rows = await uow.deposits.list_for_user(uid, 10)
    assert any(r.status == DepositStatus.FLAGGED.value for r in rows)

    # re-ingesting a flagged deposit does not credit it either
    assert await _ingest_all(wiring) == "flagged"
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("100", USDT)


async def test_rg_deposit_limit_under_limit_credits(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    async with wiring.uowf() as uow:
        await uow.rg.set_limits(uid, RGLimits(deposit_daily=Money.of("1000", USDT)))
        await uow.commit()
    confs = wiring.settings.deposit_confirmations
    wiring.ton.queue_deposit(memo=f"AURUM-{uid}", amount="500", confirmations=confs)
    assert await _ingest_all(wiring) == "credited"
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("600", USDT)


async def test_orphan_sweep_marks_stale_pending(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    # detected but stuck under-confirmed forever
    wiring.ton.queue_deposit(memo=f"AURUM-{uid}", amount="200", confirmations=0)
    assert await _ingest_all(wiring) == "pending"
    # drain the chain so confirmations() reports 0 and the tx is no longer returned
    wiring.ton._incoming.clear()
    wiring.ton._confirmations.clear()

    # not yet past the grace window → nothing swept
    assert await wiring.deposits.sweep_orphans() == 0

    # advance the clock past the grace window → the stale deposit is orphaned
    wiring.clock.advance(seconds=wiring.settings.deposit_orphan_grace_seconds + 1)
    assert await wiring.deposits.sweep_orphans() == 1
    async with wiring.uowf() as uow:
        rows = await uow.deposits.list_for_user(uid, 10)
    assert any(r.status == DepositStatus.ORPHANED.value for r in rows)
    # no funds moved: balance is still just the bonus
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("100", USDT)


async def test_orphan_sweep_credits_a_slow_but_real_deposit(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    tx = wiring.ton.queue_deposit(memo=f"AURUM-{uid}", amount="200", confirmations=0)
    assert await _ingest_all(wiring) == "pending"
    # it was slow but is now fully confirmed on-chain
    wiring.ton.advance_confirmations(tx, wiring.settings.deposit_confirmations)
    wiring.clock.advance(seconds=wiring.settings.deposit_orphan_grace_seconds + 1)
    # the sweep re-confirms and credits rather than orphaning a real deposit
    assert await wiring.deposits.sweep_orphans() == 0
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("300", USDT)


async def test_withdrawal_broadcast_then_confirmer_finalizes(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")
    result = await wiring.wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=Money.of("100", USDT), idempotency_key="bc1"
    )
    shim = _ContainerShim(wiring)
    await _process_one(shim, result.id)  # type: ignore[arg-type]
    w = await wiring.uowf().withdrawals.get(result.id)
    assert w.status == WithdrawalStatus.BROADCAST
    assert w.tx_hash is not None
    # confirmer finalizes once confirmations are sufficient
    await _confirm_one(shim, result.id)  # type: ignore[arg-type]
    w = await wiring.uowf().withdrawals.get(result.id)
    assert w.status == WithdrawalStatus.CONFIRMED


async def test_withdrawal_confirmer_refunds_on_timeout(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")
    result = await wiring.wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=Money.of("100", USDT), idempotency_key="bc2"
    )
    shim = _ContainerShim(wiring)
    await _process_one(shim, result.id)  # type: ignore[arg-type]
    # simulate a tx that never confirms on-chain
    w = await wiring.uowf().withdrawals.get(result.id)
    assert w.tx_hash is not None
    wiring.ton._confirmations[w.tx_hash] = 0

    # before the timeout: still BROADCAST
    await _confirm_one(shim, result.id)  # type: ignore[arg-type]
    assert (await wiring.uowf().withdrawals.get(result.id)).status == WithdrawalStatus.BROADCAST

    # past the broadcast timeout: refunded, balance restored
    wiring.clock.advance(seconds=wiring.settings.withdrawal_broadcast_timeout_seconds + 1)
    await _confirm_one(shim, result.id)  # type: ignore[arg-type]
    w = await wiring.uowf().withdrawals.get(result.id)
    assert w.status == WithdrawalStatus.REFUNDED
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("600", USDT)  # fully refunded

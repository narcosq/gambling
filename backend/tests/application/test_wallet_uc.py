"""Use-case tests for deposits and withdrawals (reserve/finalize/refund, review)."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from decimal import Decimal
from types import SimpleNamespace

import pytest

from app.domain.entities import WithdrawalStatus
from app.domain.errors import InsufficientFunds, InvalidAddress
from app.domain.money import Currency, Money
from app.presentation.worker.workers import _confirm_one, _process_one

pytestmark = pytest.mark.asyncio
USDT = Currency.USDT
VALID_ADDR = "EQ" + "A" * 46


async def test_deposit_credits_once(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("600", USDT)  # 100 bonus + 500 deposit
    # re-ingesting the same transfer must NOT double-credit
    for t in await wiring.ton.list_incoming_jetton_transfers(None):
        await wiring.deposits.ingest_transfer(t)
    bal2 = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal2 == Money.of("600", USDT)


async def test_deposit_under_confirmed_not_credited(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    wiring.ton.queue_deposit(memo=f"AURUM-{uid}", amount="200", confirmations=1)
    for t in await wiring.ton.list_incoming_jetton_transfers(None):
        status = await wiring.deposits.ingest_transfer(t)
    assert status == "pending"
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("100", USDT)  # only the bonus


async def test_withdraw_reserve_and_finalize(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")

    result = await wiring.wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=Money.of("100", USDT), idempotency_key="wd1"
    )
    assert result.status == WithdrawalStatus.RESERVED.value
    assert result.balance == Money.of("500", USDT)  # 600 - 100 reserved

    # the processor broadcasts (BROADCAST, tx hash recorded) — not yet confirmed
    shim = _ContainerShim(wiring)
    await _process_one(shim, result.id)  # type: ignore[arg-type]
    w = await wiring.uowf().withdrawals.get(result.id)
    assert w.status == WithdrawalStatus.BROADCAST
    assert w.tx_hash is not None
    # the confirmer finalizes once on-chain confirmations are sufficient
    await _confirm_one(shim, result.id)  # type: ignore[arg-type]
    w = await wiring.uowf().withdrawals.get(result.id)
    assert w.status == WithdrawalStatus.CONFIRMED
    assert w.tx_hash is not None
    # idempotent: re-running the confirmer must not double-post the finalize
    await _confirm_one(shim, result.id)  # type: ignore[arg-type]
    # fees account collected the withdrawal fee exactly once
    pnl = await wiring.admin.house_pnl()
    assert Decimal(pnl["fees"]) == Decimal("1")


async def test_withdraw_failure_refunds(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")
    result = await wiring.wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=Money.of("100", USDT), idempotency_key="wd2"
    )
    # force the chain send to fail by draining the hot wallet
    wiring.ton.set_hot_balance("0")
    await _process_one(_ContainerShim(wiring), result.id)  # type: ignore[arg-type]
    w = await wiring.uowf().withdrawals.get(result.id)
    assert w.status == WithdrawalStatus.REFUNDED
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("600", USDT)  # fully refunded


async def test_withdraw_insufficient(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    with pytest.raises(InsufficientFunds):
        await wiring.wallet.request_withdrawal(
            user_id=uid,
            to_address=VALID_ADDR,
            amount=Money.of("100000", USDT),
            idempotency_key="wd3",
        )


async def test_withdraw_invalid_address(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    with pytest.raises(InvalidAddress):
        await wiring.wallet.request_withdrawal(
            user_id=uid,
            to_address="not-an-address",
            amount=Money.of("50", USDT),
            idempotency_key="wd4",
        )


async def test_withdraw_idempotent(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")
    a = await wiring.wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=Money.of("50", USDT), idempotency_key="dup"
    )
    b = await wiring.wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=Money.of("50", USDT), idempotency_key="dup"
    )
    assert a.id == b.id
    assert len(wiring.db.withdrawals) == 1


async def test_withdraw_review_threshold(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "5000")
    result = await wiring.wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=Money.of("2000", USDT), idempotency_key="big"
    )
    assert result.review is True
    assert result.status == WithdrawalStatus.REVIEW.value
    queue = await wiring.admin.review_queue()
    assert any(t.id == result.id for t in queue)
    # approve → processor broadcasts, confirmer finalizes
    await wiring.admin.approve_withdrawal(admin="op", withdrawal_id=result.id)
    shim = _ContainerShim(wiring)
    await _process_one(shim, result.id)  # type: ignore[arg-type]
    await _confirm_one(shim, result.id)  # type: ignore[arg-type]
    w = await wiring.uowf().withdrawals.get(result.id)
    assert w.status == WithdrawalStatus.CONFIRMED


class _ContainerShim:
    """Minimal shim exposing what the withdrawal processor needs from a container."""

    def __init__(self, wiring: SimpleNamespace) -> None:
        self.uow_factory = wiring.uowf
        self.ton = wiring.ton
        self.settings = wiring.settings
        self.clock = wiring.clock

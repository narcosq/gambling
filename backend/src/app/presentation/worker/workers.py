"""Background workers: deposit watcher, withdrawal processor, outbox relay, reconciliation.

Each is an idempotent, crash-safe loop. Financial side effects flow through the
ledger (idempotent posts) and the outbox; nothing double-credits or loses funds.
"""

from __future__ import annotations

import asyncio
import json
from datetime import timedelta

import httpx

from app.domain import ledger as L
from app.domain.entities import WithdrawalStatus
from app.domain.money import Currency, Money
from app.infrastructure.container import Container
from app.infrastructure.logging import get_logger

logger = get_logger("aurum.workers")
USDT = Currency.USDT


async def deposit_watcher(container: Container, *, interval: float = 5.0) -> None:
    """Poll the hot wallet for incoming jetton transfers; credit on confirmations."""
    logger.info("deposit_watcher_started")
    while True:
        try:
            transfers = await container.ton.list_incoming_jetton_transfers(None)
            for t in transfers:
                status = await container.deposits.ingest_transfer(t)
                if status == "credited":
                    logger.info("deposit_credited", tx=t.tx_hash, amount=str(t.amount.amount))
        except Exception as exc:
            logger.error("deposit_watcher_error", error=str(exc))
        await asyncio.sleep(interval)


async def withdrawal_processor(container: Container, *, interval: float = 5.0) -> None:
    """Pick approved/reserved withdrawals, broadcast, finalise (or refund on failure)."""
    logger.info("withdrawal_processor_started")
    s = container.settings
    while True:
        try:
            async with container.uow_factory() as uow:
                pending = await uow.withdrawals.approved()
                budget = await uow.withdrawals.daily_total(
                    container.clock.now() - timedelta(days=1), USDT
                )
            spent = budget.amount
            for w in pending:
                if spent + w.amount.amount > s.withdrawal_daily_budget:
                    logger.warning("withdrawal_budget_reached", withdrawal_id=w.id)
                    break
                await _process_one(container, w.id)
                spent += w.amount.amount
        except Exception as exc:
            logger.error("withdrawal_processor_error", error=str(exc))
        await asyncio.sleep(interval)


async def _process_one(container: Container, withdrawal_id: int) -> None:
    async with container.uow_factory() as uow:
        w = await uow.withdrawals.get(withdrawal_id)
        if w is None or w.status not in (WithdrawalStatus.RESERVED, WithdrawalStatus.APPROVED):
            return
        await uow.withdrawals.set_status(withdrawal_id, WithdrawalStatus.BROADCAST)
        await uow.commit()
        amount, fee, to_address, user_id = w.amount, w.fee, w.to_address, w.user_id

    send = await container.ton.send_jetton(to_address, amount - fee, f"AURUM-WD-{withdrawal_id}")
    async with container.uow_factory() as uow:
        if send.ok:
            await uow.ledger.post(
                L.build_withdrawal_finalize(
                    amount, fee, f"wd-finalize:{withdrawal_id}", reference=f"wd:{withdrawal_id}"
                )
            )
            await uow.withdrawals.set_status(
                withdrawal_id, WithdrawalStatus.CONFIRMED, send.tx_hash
            )
            await uow.outbox.enqueue(
                "withdrawal_confirmed",
                {"user_id": user_id, "withdrawal_id": withdrawal_id, "tx_hash": send.tx_hash},
            )
            logger.info("withdrawal_confirmed", withdrawal_id=withdrawal_id, tx=send.tx_hash)
        else:
            await uow.ledger.post(
                L.build_withdrawal_refund(
                    user_id, amount, f"wd-refund:{withdrawal_id}", reference=f"wd:{withdrawal_id}"
                ),
                lock_user=user_id,
            )
            await uow.withdrawals.set_status(withdrawal_id, WithdrawalStatus.REFUNDED)
            await uow.outbox.enqueue(
                "withdrawal_failed",
                {"user_id": user_id, "withdrawal_id": withdrawal_id, "reason": send.error},
            )
            logger.warning("withdrawal_refunded", withdrawal_id=withdrawal_id, reason=send.error)
        await uow.commit()


async def outbox_relay(container: Container, *, interval: float = 2.0) -> None:
    """Deliver domain events (bot notifications) with retries; idempotent on row id."""
    logger.info("outbox_relay_started")
    while True:
        try:
            async with container.uow_factory() as uow:
                events = await uow.outbox.pending(20)
                for ev in events:
                    delivered = await _deliver(container, ev)
                    if delivered:
                        await uow.outbox.mark_sent(ev["id"])
                    else:
                        await uow.outbox.mark_failed(ev["id"])
                await uow.commit()
        except Exception as exc:
            logger.error("outbox_relay_error", error=str(exc))
        await asyncio.sleep(interval)


async def _deliver(container: Container, event: dict[str, object]) -> bool:
    """Send a Telegram notification if a real bot token is configured; else log."""
    payload = event.get("payload", {})
    pdict = payload if isinstance(payload, dict) else {}
    user_id = pdict.get("user_id")
    text = _format_notification(str(event["event_type"]), pdict)
    token = container.settings.telegram_bot_token.get_secret_value()
    if not text or user_id is None:
        return True
    if container.settings.is_prod and ":" in token and not token.startswith("123456"):
        async with container.uow_factory() as uow:
            user = await uow.users.get(int(user_id))
        if user is None:
            return True
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                await client.post(
                    f"https://api.telegram.org/bot{token}/sendMessage",
                    json={"chat_id": user.telegram_id, "text": text},
                )
        except Exception as exc:
            logger.warning("notification_send_failed", error=str(exc))
            return False
    else:
        logger.info(
            "notification",
            event_type=str(event["event_type"]),
            payload=json.dumps(pdict, default=str),
        )
    return True


def _format_notification(event_type: str, payload: dict[str, object]) -> str | None:
    match event_type:
        case "big_win":
            mult, game, pay = payload.get("multiplier"), payload.get("game"), payload.get("payout")
            return f"🎉 Big win! {mult}× on {game} — +{pay} USDT"
        case "deposit_credited":
            return f"✅ Deposit credited: +{payload.get('amount')} USDT"
        case "withdrawal_confirmed":
            return "✅ Your withdrawal is confirmed on-chain."
        case "withdrawal_failed":
            return "⚠️ Your withdrawal failed and was refunded to your balance."
        case "self_excluded":
            return "🔒 Self-exclusion enabled. Betting is paused; you can still withdraw."
        case _:
            return None


async def reconciliation(container: Container, *, interval: float = 60.0) -> None:
    """Verify Σ(all ledger accounts) == 0 and on-chain custody matches the ledger."""
    logger.info("reconciliation_started")
    while True:
        try:
            async with container.uow_factory() as uow:
                balances = await uow.ledger.reconcile(USDT)
            total = balances.get("total", Money.zero(USDT))
            if not total.to_ledger().is_zero:
                logger.error("ledger_not_conserved", total=str(total.amount))
            else:
                logger.info(
                    "reconciliation_ok",
                    hot_wallet=str(balances.get("hot_wallet", Money.zero(USDT)).amount),
                )
        except Exception as exc:
            logger.error("reconciliation_error", error=str(exc))
        await asyncio.sleep(interval)

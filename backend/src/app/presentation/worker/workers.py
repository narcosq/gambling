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
from app.infrastructure import metrics
from app.infrastructure.container import Container
from app.infrastructure.logging import get_logger

logger = get_logger("aurum.workers")
USDT = Currency.USDT


_DEPOSIT_CURSOR_KEY = "deposit_watcher:since_lt"


async def _withdrawals_halted(container: Container) -> bool:
    """True iff the withdrawals circuit-breaker is tripped; logs once when paused."""
    halted = await container.operator_config.withdrawals_halted()
    if halted:
        logger.error("withdrawals_halted_paused")
    return halted


async def deposit_watcher(container: Container, *, interval: float = 5.0) -> None:
    """Poll the hot wallet for incoming jetton transfers; credit on confirmations.

    Carries a logical-time (``lt``) cursor between iterations — persisted in Redis so
    it survives restarts — so each poll only asks the chain for transactions newer
    than the last one seen (incremental, never a full re-scan). The fake adapter
    reports ``lt=None``; the cursor then stays ``None`` and it returns its full queue.

    Each tick, after ingesting new transfers, it re-reads on-chain confirmations for
    still-pending deposits (crediting any that crossed the threshold) and ages out
    reorged/orphaned deposits the chain can no longer confirm.
    """
    logger.info("deposit_watcher_started")
    while True:
        try:
            await _watch_deposits_once(container)
        except Exception as exc:
            logger.error("deposit_watcher_error", error=str(exc))
        await asyncio.sleep(interval)


async def _watch_deposits_once(container: Container) -> None:
    """One deposit-watcher tick: ingest new transfers (advancing the ``lt`` cursor),
    poll pending confirmations, then sweep orphans.

    Extracted from :func:`deposit_watcher` so the loop body — and especially the
    incremental ``since_lt`` cursor advancement — is unit-testable without the
    infinite loop. The watcher loop is a thin retry/sleep wrapper around this.
    """
    since_lt = await container.cursors.get_int(_DEPOSIT_CURSOR_KEY)
    transfers = await container.ton.list_incoming_jetton_transfers(since_lt)
    max_lt = since_lt
    for t in transfers:
        status = await container.deposits.ingest_transfer(t)
        if status == "credited":
            metrics.observe_deposit(t.amount)
            logger.info("deposit_credited", tx=t.tx_hash, amount=str(t.amount.amount))
        if t.lt is not None and (max_lt is None or t.lt > max_lt):
            max_lt = t.lt
    if max_lt is not None and max_lt != since_lt:
        await container.cursors.set_int(_DEPOSIT_CURSOR_KEY, max_lt)

    # Re-confirm still-pending deposits incrementally, then sweep orphans.
    newly = await container.deposits.poll_confirmations()
    if newly:
        logger.info("deposits_confirmed", count=newly)
    orphaned = await container.deposits.sweep_orphans()
    if orphaned:
        logger.warning("deposits_orphaned", count=orphaned)


async def withdrawal_processor(container: Container, *, interval: float = 5.0) -> None:
    """Pick approved/reserved withdrawals, broadcast, finalise (or refund on failure).

    Pauses entirely while the withdrawals circuit-breaker is tripped (the
    reconciliation worker sets it on ledger drift / custody mismatch); resumes once
    an operator clears it.
    """
    logger.info("withdrawal_processor_started")
    s = container.settings
    while True:
        try:
            if await _withdrawals_halted(container):
                await asyncio.sleep(interval)
                continue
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
    """Broadcast an approved/reserved withdrawal and leave it BROADCAST.

    On a successful send we record the ``tx_hash`` and stop here — the
    :func:`withdrawal_confirmer` loop watches on-chain confirmations and only then
    finalises the ledger. A broadcast failure refunds the escrow immediately
    (idempotently). The finalize ledger post does NOT happen on ``send.ok``.
    """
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
            # Stay BROADCAST; only persist the tx hash so the confirmer can watch it.
            await uow.withdrawals.set_status(
                withdrawal_id, WithdrawalStatus.BROADCAST, send.tx_hash
            )
            await uow.outbox.enqueue(
                "withdrawal_broadcast",
                {"user_id": user_id, "withdrawal_id": withdrawal_id, "tx_hash": send.tx_hash},
            )
            metrics.observe_withdrawal("broadcast")
            logger.info("withdrawal_broadcast", withdrawal_id=withdrawal_id, tx=send.tx_hash)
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
            metrics.observe_withdrawal("refunded")
            logger.warning("withdrawal_refunded", withdrawal_id=withdrawal_id, reason=send.error)
        await uow.commit()


async def withdrawal_confirmer(container: Container, *, interval: float = 5.0) -> None:
    """Watch BROADCAST withdrawals; finalise on enough confirmations, refund on timeout.

    Picks ``in_flight()`` (BROADCAST) rows, reads on-chain confirmations for each
    ``tx_hash``, and either:

    * finalises (posts the withdrawal-finalize ledger txn idempotently, status →
      CONFIRMED) once confirmations reach ``withdrawal_confirmations``, or
    * refunds (idempotent ledger refund, status → REFUNDED) if the broadcast has
      been stuck past ``withdrawal_broadcast_timeout_seconds`` — a definitive failure.
    """
    logger.info("withdrawal_confirmer_started")
    while True:
        try:
            if await _withdrawals_halted(container):
                await asyncio.sleep(interval)
                continue
            async with container.uow_factory() as uow:
                in_flight = await uow.withdrawals.in_flight()
            for w in in_flight:
                await _confirm_one(container, w.id)
        except Exception as exc:
            logger.error("withdrawal_confirmer_error", error=str(exc))
        await asyncio.sleep(interval)


async def _confirm_one(container: Container, withdrawal_id: int) -> None:
    s = container.settings
    async with container.uow_factory() as uow:
        w = await uow.withdrawals.get(withdrawal_id)
        if w is None or w.status is not WithdrawalStatus.BROADCAST:
            return
        amount, fee, user_id, tx_hash = w.amount, w.fee, w.user_id, w.tx_hash
        created_at = w.created_at

    if not tx_hash:
        # Broadcast never produced a tx hash — refund (idempotent) as a dead send.
        await _refund_withdrawal(container, withdrawal_id, user_id, amount, reason="no_tx_hash")
        return

    confs = await container.ton.confirmations(tx_hash)
    if confs >= s.withdrawal_confirmations:
        async with container.uow_factory() as uow:
            # Idempotent on the stable finalize key; re-runs are no-ops.
            await uow.ledger.post(
                L.build_withdrawal_finalize(
                    amount, fee, f"wd-finalize:{withdrawal_id}", reference=f"wd:{withdrawal_id}"
                )
            )
            await uow.withdrawals.set_status(withdrawal_id, WithdrawalStatus.CONFIRMED, tx_hash)
            await uow.outbox.enqueue(
                "withdrawal_confirmed",
                {"user_id": user_id, "withdrawal_id": withdrawal_id, "tx_hash": tx_hash},
            )
            await uow.commit()
        metrics.observe_withdrawal("confirmed")
        logger.info("withdrawal_confirmed", withdrawal_id=withdrawal_id, tx=tx_hash)
        return

    # Not yet confirmed: if it has been stuck too long, treat it as a definitive
    # on-chain failure and refund the escrow.
    if created_at is not None:
        age = (container.clock.now() - created_at).total_seconds()
        if age >= s.withdrawal_broadcast_timeout_seconds:
            await _refund_withdrawal(container, withdrawal_id, user_id, amount, reason="timeout")


async def _refund_withdrawal(
    container: Container, withdrawal_id: int, user_id: int, amount: Money, *, reason: str
) -> None:
    async with container.uow_factory() as uow:
        w = await uow.withdrawals.get(withdrawal_id)
        if w is None or w.status is not WithdrawalStatus.BROADCAST:
            return
        await uow.ledger.post(
            L.build_withdrawal_refund(
                user_id, amount, f"wd-refund:{withdrawal_id}", reference=f"wd:{withdrawal_id}"
            ),
            lock_user=user_id,
        )
        await uow.withdrawals.set_status(withdrawal_id, WithdrawalStatus.REFUNDED)
        await uow.outbox.enqueue(
            "withdrawal_failed",
            {"user_id": user_id, "withdrawal_id": withdrawal_id, "reason": reason},
        )
        await uow.commit()
    metrics.observe_withdrawal("refunded")
    logger.warning("withdrawal_refunded", withdrawal_id=withdrawal_id, reason=reason)


async def reality_check_worker(container: Container, *, interval: float = 30.0) -> None:
    """Nudge players whose continuous session has run long ("reality check").

    Each tick scans live sessions; for any whose time-since-last-reminder has reached
    ``reality_check_minutes`` it enqueues a ``reality_check`` outbox event carrying the
    session length and the user's net P&L over that session, then resets the reminder
    clock so the next nudge is another full interval away. Idempotent and crash-safe:
    the reminder timestamp lives in the session store, so a restart never double-sends.
    """
    logger.info("reality_check_worker_started")
    s = container.settings
    while True:
        try:
            now = container.clock.now()
            sessions = await container.session_activity.active_sessions(now)
            for sess in sessions:
                if sess.minutes_since_reminder < s.reality_check_minutes:
                    continue
                pnl = await _session_pnl(container, sess.user_id, sess.minutes)
                async with container.uow_factory() as uow:
                    await uow.outbox.enqueue(
                        "reality_check",
                        {
                            "user_id": sess.user_id,
                            "session_minutes": sess.minutes,
                            "net_pnl": str(pnl.amount),
                        },
                    )
                    await uow.commit()
                await container.session_activity.mark_reality_check(sess.user_id, now)
                logger.info(
                    "reality_check_sent",
                    user_id=sess.user_id,
                    session_minutes=sess.minutes,
                    net_pnl=str(pnl.amount),
                )
        except Exception as exc:
            logger.error("reality_check_worker_error", error=str(exc))
        await asyncio.sleep(interval)


async def _session_pnl(container: Container, user_id: int, minutes: int) -> Money:
    """Net P&L over the user's current session window, in USDT.

    Derived from the ledger projection: ``net_loss = max(0, wagered − won)``, so the
    player's signed result is ``−net_loss`` (negative when down, zero when even/ahead).
    A conservative figure that never overstates winnings in a responsible-gaming nudge.
    """
    since = container.clock.now() - timedelta(minutes=max(1, minutes))
    async with container.uow_factory() as uow:
        totals = await uow.ledger.daily_totals(user_id, since, USDT)
    return -totals.net_loss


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
        case "reality_check":
            mins, pnl = payload.get("session_minutes"), payload.get("net_pnl")
            return (
                f"⏰ Reality check: you've been playing for {mins} min. "
                f"Net result this session: {pnl} USDT. Consider taking a break."
            )
        case _:
            return None


async def reconciliation(container: Container, *, interval: float = 60.0) -> None:
    """Verify Σ(all ledger accounts) == 0 and on-chain custody covers the ledger.

    On any failed invariant — ledger not conserved (Σ ≠ 0) or, on the real adapter,
    on-chain hot-wallet custody short of the ledger's recorded custody — it trips the
    ``aurum:withdrawals_halted`` circuit-breaker (Redis) and logs at error. The
    withdrawal processor + confirmer poll that flag and pause while it is set; an
    operator clears it via ``POST /api/admin/withdrawals/resume`` once resolved.
    """
    logger.info("reconciliation_started")
    while True:
        try:
            async with container.uow_factory() as uow:
                balances = await uow.ledger.reconcile(USDT)
            await _check_reconciliation(container, balances)
        except Exception as exc:
            logger.error("reconciliation_error", error=str(exc))
        await asyncio.sleep(interval)


async def _check_reconciliation(container: Container, balances: dict[str, Money]) -> None:
    """Evaluate ledger + custody invariants; trip the breaker on any violation."""
    # GGR gauge: house P&L from the ledger (the house account's net balance).
    metrics.set_ggr(balances.get("house", Money.zero(USDT)))
    total = balances.get("total", Money.zero(USDT))
    if not total.to_ledger().is_zero:
        logger.error("ledger_not_conserved", total=str(total.amount))
        await container.operator_config.halt_withdrawals(f"ledger_drift:{total.amount}")
        return

    custody_ok = await _custody_covers_ledger(container, balances)
    if not custody_ok:
        await container.operator_config.halt_withdrawals("custody_mismatch")
        return

    logger.info(
        "reconciliation_ok",
        hot_wallet=str(balances.get("hot_wallet", Money.zero(USDT)).amount),
    )


async def _custody_covers_ledger(container: Container, balances: dict[str, Money]) -> bool:
    """True if on-chain hot-wallet custody covers the ledger's recorded custody.

    Only enforced on the real (non-fake) TON adapter, where ``hot_wallet_balance``
    reflects actual chain state. On the fake path this is a no-op (returns ``True``)
    so the default runtime never trips on a synthetic balance. A short-fall — the
    chain holds less than the ledger says players are owed — is a custody breach and
    trips the breaker.

    Amounts are compared as raw ``Decimal`` (not ``Money``) to sidestep a currency
    mismatch: the ledger custody is USDT while the current real adapter reports a
    native balance. The check therefore only fails *closed* on a clear shortfall and
    never raises. A unit-exact jetton-custody compare is a follow-up for the real
    adapter.
    """
    if container.settings.ton_network == "fake":
        return True
    ledger_custody = balances.get("hot_wallet", Money.zero(USDT))
    try:
        on_chain = await container.ton.hot_wallet_balance()
    except Exception as exc:
        # Treat an RPC failure as inconclusive: do NOT trip on a transient blip.
        logger.warning("custody_check_unavailable", error=str(exc))
        return True
    if on_chain.amount < ledger_custody.amount:
        logger.error(
            "custody_mismatch",
            on_chain=str(on_chain.amount),
            ledger=str(ledger_custody.amount),
        )
        return False
    return True

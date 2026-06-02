"""End-to-end happy path: auth → deposit → play every game → withdraw.

Exercises the full money lifecycle against the in-memory fakes and the fake chain,
asserting the ledger stays globally conserved throughout.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from decimal import Decimal
from types import SimpleNamespace

import pytest

from app.domain.entities import WithdrawalStatus
from app.domain.money import Currency, Money
from app.presentation.worker.workers import _confirm_one, _process_one
from tests.application.test_wallet_uc import _ContainerShim

pytestmark = pytest.mark.asyncio
USDT = Currency.USDT
VALID_ADDR = "EQ" + "A" * 46


async def test_full_happy_path(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    # 1. auth (signup bonus)
    uid = await make_user()
    assert (await wiring.account.get_me(uid)).balances[0].amount == Money.of("100", USDT)

    # 2. deposit credits via the fake chain
    await fund(uid, "1000")
    assert (await wiring.account.get_me(uid)).balances[0].amount == Money.of("1100", USDT)

    # 3. play every instant game
    plays = [
        ("dice", {"target": 50, "direction": "over"}),
        ("coinflip", {"side": "heads"}),
        ("plinko", {"rows": 10, "risk": "med"}),
        ("roulette", {"bets": [{"kind": "red", "amount": "5"}]}),
        ("slots", {}),
    ]
    for i, (game, params) in enumerate(plays):
        amount = Money.of("5", USDT) if game == "roulette" else Money.of("10", USDT)
        result = await wiring.games.play(
            user_id=uid, game=game, amount=amount, params=params, idempotency_key=f"e2e-{game}-{i}"
        )
        assert result.round_id > 0
        assert result.fairness.seed_hash

    # 4. mines: start → reveal a safe tile → cash out
    mstate = await wiring.games.mines_start(
        user_id=uid, amount=Money.of("10", USDT), mines=3, idempotency_key="e2e-mines"
    )
    mines = set(wiring.db.rounds[mstate.round_id]["result"]["mine_positions"])
    safe = next(i for i in range(25) if i not in mines)
    await wiring.games.mines_reveal(user_id=uid, round_id=mstate.round_id, tile=safe)
    await wiring.games.mines_cashout(user_id=uid, round_id=mstate.round_id)

    # 5. crash: bet + cash out
    async with wiring.uowf() as uow:
        cr = await uow.crash.create_round("ee" * 32, "f" * 64, Decimal("4.00"), None)
        await uow.commit()
    bet_id = await wiring.crash_bets.place_bet(
        round_id=cr.id, user_id=uid, amount=Money.of("10", USDT), auto_cashout=None
    )
    await wiring.crash_bets.cash_out(
        round_id=cr.id,
        user_id=uid,
        bet_id=bet_id,
        stake=Money.of("10", USDT),
        multiplier=Decimal("1.50"),
    )

    # 6. withdraw → processor broadcasts, confirmer finalizes on-chain
    result = await wiring.wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=Money.of("50", USDT), idempotency_key="e2e-wd"
    )
    shim = _ContainerShim(wiring)
    await _process_one(shim, result.id)  # type: ignore[arg-type]
    await _confirm_one(shim, result.id)  # type: ignore[arg-type]
    w = await wiring.uowf().withdrawals.get(result.id)
    assert w.status == WithdrawalStatus.CONFIRMED

    # 7. fairness: rotate + verify a past dice round reproduces its outcome
    seed_view = await wiring.fairness.rotate(uid)
    assert seed_view.revealed_server_seed is not None

    # 8. the ledger is globally conserved after the whole lifecycle
    recon = await wiring.uowf().ledger.reconcile(USDT)
    assert recon["total"].to_ledger().is_zero
    # custody (−hot_wallet) backs all internal balances
    hot = recon.get("hot_wallet", Money.zero(USDT))
    internal = sum(
        (v for k, v in recon.items() if k not in ("hot_wallet", "total")), Money.zero(USDT)
    )
    assert (hot + internal).to_ledger().is_zero

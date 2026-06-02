"""Coverage for auth refresh, fairness, account, social, admin, wallet views."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from types import SimpleNamespace

import pytest

from app.domain.errors import AuthError, FairnessError, GameRoundError
from app.domain.money import Currency, Money
from app.presentation.api.schemas import me_json

pytestmark = pytest.mark.asyncio
USDT = Currency.USDT
VECTOR_SEED = "1b9f7c2e4a6d8003f5e1c7b9a2d4f60815273948affe0112233445566778899a"
VALID_ADDR = "EQ" + "A" * 46


# --- auth ---
async def test_refresh_cycle(wiring: SimpleNamespace) -> None:
    res = await wiring.auth.authenticate_telegram("dev:42:neo")
    refreshed = await wiring.auth.refresh(res.refresh_token)
    assert refreshed.access_token and refreshed.user.id == res.user.id


async def test_refresh_rejects_garbage(wiring: SimpleNamespace) -> None:
    with pytest.raises(AuthError):
        await wiring.auth.refresh("not-a-jwt")


async def test_refresh_rejects_access_token(wiring: SimpleNamespace) -> None:
    res = await wiring.auth.authenticate_telegram("dev:42:neo")
    with pytest.raises(AuthError):
        await wiring.auth.refresh(res.access_token)  # access token is not a refresh token


async def test_referral_attribution(wiring: SimpleNamespace) -> None:
    inviter = await wiring.auth.authenticate_telegram("dev:1:inviter")
    invited = await wiring.auth.authenticate_telegram(f"dev:2:friend:{inviter.user.id}")
    assert invited.user.referred_by == inviter.user.id


# --- account ---
async def test_get_me_and_age_ack(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    me = await wiring.account.get_me(uid)
    assert me.user.id == uid and me.active_seed_hash
    await wiring.account.acknowledge_age(uid)
    assert (await wiring.account.get_me(uid)).user.age_ack_at is not None


async def test_get_me_unknown_user(wiring: SimpleNamespace) -> None:
    with pytest.raises(LookupError):
        await wiring.account.get_me(9999)


async def test_get_me_exposes_global_reality_check_minutes(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    # The account-wide reality-check cadence comes from operator config (not a
    # per-user RG limit) and is surfaced on /api/me for the UI to display.
    uid = await make_user()
    me = await wiring.account.get_me(uid)
    assert me.reality_check_minutes == wiring.settings.reality_check_minutes
    assert me_json(me)["reality_check_minutes"] == wiring.settings.reality_check_minutes


# --- fairness ---
async def test_fairness_seed_and_client_seed(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    seed = await wiring.fairness.get_seed(uid)
    assert len(seed.server_seed_hash) == 64
    updated = await wiring.fairness.set_client_seed(uid, "my-lucky-seed")
    assert updated.client_seed == "my-lucky-seed"


async def test_client_seed_validation(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    with pytest.raises(FairnessError):
        await wiring.fairness.set_client_seed(uid, "x" * 100)


async def test_rotate_reveals_previous(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    before = await wiring.fairness.get_seed(uid)
    rotated = await wiring.fairness.rotate(uid)
    assert rotated.revealed_server_seed is not None
    assert rotated.server_seed_hash != before.server_seed_hash
    assert rotated.nonce == 0


async def test_verify_reproduces_outcome(wiring: SimpleNamespace) -> None:
    res = wiring.fairness.verify(
        server_seed=VECTOR_SEED,
        client_seed="aurum-player-001",
        nonce=0,
        game="dice",
        params={"target": 50, "direction": "over"},
    )
    assert res.game == "dice" and res.multiplier and "roll" in res.result


# --- social ---
async def test_leaderboard_and_history(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    for i in range(3):
        await wiring.games.play(
            user_id=uid,
            game="dice",
            amount=Money.of("10", USDT),
            params={"target": 50, "direction": "over"},
            idempotency_key=f"lb{i}",
        )
    board = await wiring.social.leaderboard(window="all", metric="wager")
    assert board and board[0].rank == 1
    history = await wiring.social.history(user_id=uid)
    assert len(history) == 3
    pnl = await wiring.social.house_pnl()
    assert "ggr" in pnl


# --- admin ---
async def test_admin_reject_refunds(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "5000")
    wd = await wiring.wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=Money.of("2000", USDT), idempotency_key="rej"
    )
    out = await wiring.admin.reject_withdrawal(admin="op", withdrawal_id=wd.id)
    assert out == "rejected_and_refunded"
    bal = (await wiring.account.get_me(uid)).balances[0].amount
    assert bal == Money.of("5100", USDT)  # fully refunded (100 bonus + 5000 deposit)


async def test_admin_approve_unknown_raises(wiring: SimpleNamespace) -> None:
    with pytest.raises(GameRoundError):
        await wiring.admin.approve_withdrawal(admin="op", withdrawal_id=4242)


# --- wallet views ---
async def test_deposit_info_and_transactions(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    info = await wiring.wallet.deposit_info(uid)
    assert info.memo == f"AURUM-{uid}" and info.address
    await fund(uid, "100")
    txs = await wiring.wallet.transactions(uid)
    assert any(t.kind == "deposit" for t in txs)


async def test_tonconnect_flow(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    challenge = await wiring.wallet.tonconnect_challenge(uid)
    assert "payload" in challenge
    linked = await wiring.wallet.tonconnect_verify(uid, VALID_ADDR, "proof-sig")
    assert linked["linked_address"] == VALID_ADDR

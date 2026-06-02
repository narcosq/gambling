"""Use-case tests: withdrawal 2FA step-up + per-user address allow-list."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from types import SimpleNamespace

import pytest

from app.application.dto import TwoFactorEnrollment
from app.domain.errors import (
    AddressNotAllowed,
    AddressNotFound,
    InvalidAddress,
    TwoFactorAlreadyEnabled,
    TwoFactorInvalid,
    TwoFactorNotEnrolled,
    TwoFactorRequired,
)
from app.domain.money import Currency, Money
from app.infrastructure import totp

pytestmark = pytest.mark.asyncio
USDT = Currency.USDT
VALID_ADDR = "EQ" + "A" * 46
OTHER_ADDR = "EQ" + "B" * 46


async def _enable_2fa(wiring: SimpleNamespace, uid: int) -> str:
    enrollment: TwoFactorEnrollment = await wiring.two_factor.enroll(uid)
    code = totp.generate_code(enrollment.secret, at=wiring.clock.now().timestamp())
    await wiring.two_factor.enable(uid, code)
    return enrollment.secret


# --- 2FA enrollment lifecycle ------------------------------------------------
async def test_enroll_returns_secret_and_uri(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    enrollment = await wiring.two_factor.enroll(uid)
    assert enrollment.secret
    assert enrollment.otpauth_uri.startswith("otpauth://totp/")
    # pending, not yet enabled
    state = await wiring.uowf().users.get_two_factor(uid)
    assert state.enabled is False
    assert state.secret == enrollment.secret


async def test_enable_with_valid_code_then_already_enabled(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    await _enable_2fa(wiring, uid)
    state = await wiring.uowf().users.get_two_factor(uid)
    assert state.enabled is True
    # re-enrolling while enabled is refused
    with pytest.raises(TwoFactorAlreadyEnabled):
        await wiring.two_factor.enroll(uid)


async def test_enable_with_bad_code_rejected(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    enrollment = await wiring.two_factor.enroll(uid)
    bad = totp.generate_code(enrollment.secret, at=wiring.clock.now().timestamp() + 600)
    with pytest.raises(TwoFactorInvalid):
        await wiring.two_factor.enable(uid, bad)


async def test_enable_without_enrollment_rejected(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    with pytest.raises(TwoFactorNotEnrolled):
        await wiring.two_factor.enable(uid, "123456")


async def test_disable_requires_valid_code(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    secret = await _enable_2fa(wiring, uid)
    bad = totp.generate_code(secret, at=wiring.clock.now().timestamp() + 600)
    with pytest.raises(TwoFactorInvalid):
        await wiring.two_factor.disable(uid, bad)
    code = totp.generate_code(secret, at=wiring.clock.now().timestamp())
    await wiring.two_factor.disable(uid, code)
    state = await wiring.uowf().users.get_two_factor(uid)
    assert state.enabled is False
    assert state.secret is None


# --- withdrawal 2FA gating ---------------------------------------------------
async def test_withdraw_without_2fa_unchanged(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")
    result = await wiring.wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=Money.of("100", USDT), idempotency_key="w0"
    )
    assert result.id > 0


async def test_withdraw_with_2fa_requires_code(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")
    await _enable_2fa(wiring, uid)
    with pytest.raises(TwoFactorRequired):
        await wiring.wallet.request_withdrawal(
            user_id=uid, to_address=VALID_ADDR, amount=Money.of("100", USDT), idempotency_key="w1"
        )


async def test_withdraw_with_2fa_rejects_bad_code(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")
    await _enable_2fa(wiring, uid)
    bad = totp.generate_code(
        (await wiring.uowf().users.get_two_factor(uid)).secret or "",
        at=wiring.clock.now().timestamp() + 600,
    )
    with pytest.raises(TwoFactorInvalid):
        await wiring.wallet.request_withdrawal(
            user_id=uid,
            to_address=VALID_ADDR,
            amount=Money.of("100", USDT),
            idempotency_key="w2",
            two_factor_code=bad,
        )


async def test_withdraw_with_2fa_valid_code_succeeds(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")
    secret = await _enable_2fa(wiring, uid)
    code = totp.generate_code(secret, at=wiring.clock.now().timestamp())
    result = await wiring.wallet.request_withdrawal(
        user_id=uid,
        to_address=VALID_ADDR,
        amount=Money.of("100", USDT),
        idempotency_key="w3",
        two_factor_code=code,
    )
    assert result.balance == Money.of("500", USDT)  # 600 - 100 reserved


# --- address allow-list ------------------------------------------------------
async def test_add_list_remove_address(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    view = await wiring.wallet.add_address(uid, VALID_ADDR, "cold wallet")
    listed = await wiring.wallet.list_addresses(uid)
    assert [a.id for a in listed] == [view.id]
    assert listed[0].label == "cold wallet"
    await wiring.wallet.remove_address(uid, view.id)
    assert await wiring.wallet.list_addresses(uid) == []


async def test_add_address_rejects_invalid(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    with pytest.raises(InvalidAddress):
        await wiring.wallet.add_address(uid, "not-an-address", None)


async def test_remove_unknown_address_raises(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    with pytest.raises(AddressNotFound):
        await wiring.wallet.remove_address(uid, 999)


async def test_add_address_is_idempotent(
    make_user: Callable[..., Awaitable[int]], wiring: SimpleNamespace
) -> None:
    uid = await make_user()
    a = await wiring.wallet.add_address(uid, VALID_ADDR, None)
    b = await wiring.wallet.add_address(uid, VALID_ADDR, "relabel")
    assert a.id == b.id
    assert len(await wiring.wallet.list_addresses(uid)) == 1


async def test_withdraw_no_allowlist_permits_any(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")
    # No saved addresses -> back-compat: any valid address allowed.
    result = await wiring.wallet.request_withdrawal(
        user_id=uid, to_address=OTHER_ADDR, amount=Money.of("100", USDT), idempotency_key="a0"
    )
    assert result.id > 0


async def test_withdraw_with_allowlist_enforces_membership(
    make_user: Callable[..., Awaitable[int]],
    fund: Callable[..., Awaitable[None]],
    wiring: SimpleNamespace,
) -> None:
    uid = await make_user()
    await fund(uid, "500")
    await wiring.wallet.add_address(uid, VALID_ADDR, None)
    # an address NOT on the list is refused
    with pytest.raises(AddressNotAllowed):
        await wiring.wallet.request_withdrawal(
            user_id=uid, to_address=OTHER_ADDR, amount=Money.of("100", USDT), idempotency_key="a1"
        )
    # the saved address goes through
    result = await wiring.wallet.request_withdrawal(
        user_id=uid, to_address=VALID_ADDR, amount=Money.of("100", USDT), idempotency_key="a2"
    )
    assert result.id > 0

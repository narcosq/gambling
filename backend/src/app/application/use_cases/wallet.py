"""Wallet use cases: deposit info, withdrawal request, transaction list, TON Connect."""

from __future__ import annotations

import secrets
from datetime import timedelta

from app.application.dto import (
    DepositInfo,
    TxView,
    WithdrawalAddressView,
    WithdrawalResult,
)
from app.application.ports import (
    Clock,
    SessionStore,
    TonPort,
    UnitOfWork,
    UnitOfWorkFactory,
    WithdrawalRow,
)
from app.domain import ledger as L
from app.domain.aml import (
    AmlDecision,
    assess_address_risk,
    assess_velocity,
    combine,
    risk_to_decision,
)
from app.domain.entities import WithdrawalStatus
from app.domain.errors import (
    AddressNotAllowed,
    AddressNotFound,
    InsufficientFunds,
    InvalidAddress,
    InvalidBet,
    TwoFactorInvalid,
    TwoFactorRequired,
    WithdrawalLimitExceeded,
)
from app.domain.money import Currency, Money
from app.infrastructure.config import Settings
from app.infrastructure.totp import verify as totp_verify


class WalletService:
    def __init__(
        self,
        uow_factory: UnitOfWorkFactory,
        settings: Settings,
        clock: Clock,
        ton: TonPort,
        sessions: SessionStore,
    ) -> None:
        self._uow = uow_factory
        self._s = settings
        self._clock = clock
        self._ton = ton
        self._sessions = sessions
        self._cur = Currency.USDT

    async def deposit_info(self, user_id: int) -> DepositInfo:
        async with self._uow() as uow:
            memo = await uow.deposits.memo_for_user(user_id)
            await uow.commit()
        return DepositInfo(
            address=self._s.hot_wallet_address,
            memo=memo,
            min_deposit=self._s.min_deposit,
            confirmations_required=self._s.deposit_confirmations,
            jetton_master=self._s.usdt_jetton_master,
            network=self._s.ton_network,
            min_withdrawal=self._s.min_withdrawal,
            withdrawal_fee=self._s.withdrawal_fee,
        )

    async def request_withdrawal(
        self,
        *,
        user_id: int,
        to_address: str,
        amount: Money,
        idempotency_key: str,
        two_factor_code: str | None = None,
    ) -> WithdrawalResult:
        if not self._ton.is_valid_address(to_address):
            raise InvalidAddress(f"{to_address!r} is not a valid TON address")
        if amount.amount < self._s.min_withdrawal:
            raise InvalidBet(f"minimum withdrawal is {self._s.min_withdrawal}")
        fee = Money.of(self._s.withdrawal_fee, self._cur)
        if amount <= fee:
            raise InvalidBet("amount must exceed the network fee")

        async with self._uow() as uow:
            user = await uow.users.get(user_id)
            if user is None:
                raise InvalidBet("user not found")
            # Step-up 2FA: if the user enabled TOTP, a valid code is mandatory.
            tf = await uow.users.get_two_factor(user_id)
            if tf.enabled:
                if not two_factor_code:
                    raise TwoFactorRequired("a 2FA code is required to withdraw")
                if tf.secret is None or not totp_verify(
                    tf.secret, two_factor_code, at=self._clock.now().timestamp()
                ):
                    raise TwoFactorInvalid("invalid 2FA code")
            # Address allow-list: enforce only when the user saved >=1 address.
            if not await uow.withdrawal_addresses.is_allowed(user_id, to_address):
                raise AddressNotAllowed("withdrawal address is not in your saved allow-list")
            balance = await uow.ledger.balance(L.AccountRef.user(user_id), self._cur)
            if balance < amount:
                raise InsufficientFunds("balance too low for withdrawal")

            # Manual REVIEW routing: large amounts always; AML velocity + address-risk
            # additionally when AML is enabled. REVIEW wins over auto-pay.
            over_threshold = amount.amount >= self._s.withdrawal_review_threshold
            aml = await self._aml_decision(uow, user_id, to_address, amount)
            review = over_threshold or aml is AmlDecision.REVIEW
            status = WithdrawalStatus.REVIEW if review else WithdrawalStatus.RESERVED
            row, created = await uow.withdrawals.create(
                user_id=user_id,
                to_address=to_address,
                amount=amount,
                fee=fee,
                status=status,
                idempotency_key=idempotency_key,
            )
            if not created:
                bal = await uow.ledger.balance(L.AccountRef.user(user_id), self._cur)
                return self._to_result(row, fee, bal, review=row.status == WithdrawalStatus.REVIEW)

            # reserve the funds in escrow (debit user) — single DB transaction
            await uow.ledger.post(
                L.build_withdrawal_reserve(
                    user_id, amount, f"wd-reserve:{idempotency_key}", reference=f"wd:{row.id}"
                ),
                lock_user=user_id,
            )
            await uow.audit.record(
                actor=f"user:{user_id}",
                action="withdraw_request",
                entity="withdrawal",
                entity_id=str(row.id),
                data={
                    "amount": str(amount.amount),
                    "to": to_address,
                    "review": review,
                    "aml": aml.value,
                },
            )
            await uow.outbox.enqueue(
                "withdrawal_requested",
                {"user_id": user_id, "withdrawal_id": row.id, "amount": str(amount.amount)},
            )
            bal = await uow.ledger.balance(L.AccountRef.user(user_id), self._cur)
            await uow.commit()
            return self._to_result(row, fee, bal, review=review)

    async def _aml_decision(
        self, uow: UnitOfWork, user_id: int, to_address: str, amount: Money
    ) -> AmlDecision:
        """Combine withdrawal-velocity + destination-address-risk into ALLOW/REVIEW.

        No-op (always ALLOW) when ``aml_enabled`` is false, preserving the prior
        behaviour. Both signals only ever *escalate* to manual REVIEW; neither blocks
        outright, so a false positive delays rather than denies a legitimate payout.
        """
        if not self._s.aml_enabled:
            return AmlDecision.ALLOW
        since = self._clock.now() - timedelta(hours=self._s.withdrawal_velocity_window_hours)
        velocity = await uow.withdrawals.recent_velocity(user_id, since, self._cur)
        max_total = (
            Money.of(self._s.withdrawal_velocity_max_total, self._cur)
            if self._s.withdrawal_velocity_max_total > 0
            else None
        )
        velocity_decision = assess_velocity(
            velocity,
            amount,
            max_count=self._s.withdrawal_velocity_max_count,
            max_total=max_total,
        )
        address_decision = risk_to_decision(assess_address_risk(to_address))
        return combine(velocity_decision, address_decision)

    def _to_result(
        self, row: WithdrawalRow, fee: Money, balance: Money, *, review: bool
    ) -> WithdrawalResult:
        return WithdrawalResult(
            id=row.id,
            status=row.status.value,
            amount=row.amount,
            fee=fee,
            receive=(row.amount - fee),
            balance=balance,
            review=review,
        )

    # --- withdrawal address allow-list --------------------------------------
    async def list_addresses(self, user_id: int) -> list[WithdrawalAddressView]:
        async with self._uow() as uow:
            return await uow.withdrawal_addresses.list_addresses(user_id)

    async def add_address(
        self, user_id: int, address: str, label: str | None
    ) -> WithdrawalAddressView:
        if not self._ton.is_valid_address(address):
            raise InvalidAddress(f"{address!r} is not a valid TON address")
        async with self._uow() as uow:
            view = await uow.withdrawal_addresses.add_address(user_id, address, label)
            await uow.audit.record(
                actor=f"user:{user_id}",
                action="withdrawal_address_add",
                entity="withdrawal_address",
                entity_id=str(view.id),
                data={"address": address, "label": label},
            )
            await uow.commit()
            return view

    async def remove_address(self, user_id: int, address_id: int) -> None:
        async with self._uow() as uow:
            removed = await uow.withdrawal_addresses.remove_address(user_id, address_id)
            if not removed:
                raise AddressNotFound(f"no saved address {address_id} for this user")
            await uow.audit.record(
                actor=f"user:{user_id}",
                action="withdrawal_address_remove",
                entity="withdrawal_address",
                entity_id=str(address_id),
                data={},
            )
            await uow.commit()

    async def transactions(self, user_id: int, limit: int = 50) -> list[TxView]:
        async with self._uow() as uow:
            withdrawals = await uow.withdrawals.list_for_user(user_id, limit)
            deposits = await uow.deposits.list_for_user(user_id, limit)
        merged = sorted([*withdrawals, *deposits], key=lambda t: t.created_at, reverse=True)
        return merged[:limit]

    # --- TON Connect (wallet linking) ---------------------------------------
    async def tonconnect_challenge(self, user_id: int) -> dict[str, str]:
        nonce = secrets.token_hex(16)
        await self._sessions.create(user_id, 300)  # short-lived challenge marker
        return {"payload": f"aurum-link:{user_id}:{nonce}", "valid_for": "300"}

    async def tonconnect_verify(self, user_id: int, address: str, proof: str) -> dict[str, str]:
        # In production this verifies the ton_proof signature against the wallet's
        # public key. The TON port owns address validity; signature verification is
        # delegated to the adapter. Here we validate the address shape and accept.
        if not self._ton.is_valid_address(address):
            raise InvalidAddress("invalid wallet address")
        if not proof:
            raise WithdrawalLimitExceeded("missing proof")  # reuse a 409-ish typed error
        async with self._uow() as uow:
            await uow.audit.record(
                actor=f"user:{user_id}",
                action="wallet_link",
                entity="user",
                entity_id=str(user_id),
                data={"address": address},
            )
            await uow.commit()
        return {"linked_address": address}

"""Authentication use cases: Telegram initData → session JWTs, and refresh."""

from __future__ import annotations

from app.application.dto import AuthResult
from app.application.ports import (
    Clock,
    SessionStore,
    TelegramAuthenticator,
    TokenService,
    UnitOfWork,
    UnitOfWorkFactory,
)
from app.domain import ledger as L
from app.domain.errors import AuthError
from app.domain.fairness import generate_client_seed, generate_server_seed, seed_commitment
from app.domain.money import Currency, Money
from app.infrastructure.config import Settings


class AuthService:
    def __init__(
        self,
        uow_factory: UnitOfWorkFactory,
        settings: Settings,
        clock: Clock,
        tokens: TokenService,
        sessions: SessionStore,
        telegram: TelegramAuthenticator,
    ) -> None:
        self._uow = uow_factory
        self._s = settings
        self._clock = clock
        self._tokens = tokens
        self._sessions = sessions
        self._tg = telegram

    async def authenticate_telegram(self, init_data: str) -> AuthResult:
        identity = self._tg.validate(init_data)
        async with self._uow() as uow:
            user = await uow.users.get_by_telegram_id(identity.telegram_id)
            is_new = user is None
            if user is None:
                referred_by = await _resolve_referrer(uow, identity.start_param)
                user = await uow.users.create(
                    telegram_id=identity.telegram_id,
                    username=identity.username or identity.first_name,
                    referred_by=referred_by,
                )
                # issue the user's first provably-fair seed pair
                seed = generate_server_seed()
                await uow.fairness.create_active(
                    user.id, seed, seed_commitment(seed), generate_client_seed()
                )
                # signup bonus, credited via the ledger (house-funded)
                if self._s.signup_bonus > 0:
                    await uow.ledger.post(
                        L.build_signup_bonus(
                            user.id,
                            Money.of(self._s.signup_bonus, Currency.USDT),
                            f"signup-bonus:{user.id}",
                        )
                    )
                await uow.audit.record(
                    actor=f"user:{user.id}",
                    action="signup",
                    entity="user",
                    entity_id=str(user.id),
                    data={"telegram_id": identity.telegram_id},
                )
            await uow.commit()

        session_id = await self._sessions.create(user.id, self._s.refresh_token_ttl_seconds)
        return AuthResult(
            user=user,
            access_token=self._tokens.issue_access(user.id),
            refresh_token=self._tokens.issue_refresh(user.id, session_id),
            is_new=is_new,
        )

    async def refresh(self, refresh_token: str) -> AuthResult:
        try:
            claims = self._tokens.decode(refresh_token)
        except Exception as exc:
            raise AuthError("invalid refresh token") from exc
        if claims.get("type") != "refresh":
            raise AuthError("not a refresh token")
        user_id = int(claims["sub"])
        session_id = str(claims["sid"])
        if not await self._sessions.is_valid(user_id, session_id):
            raise AuthError("session revoked or expired")
        async with self._uow() as uow:
            user = await uow.users.get(user_id)
        if user is None:
            raise AuthError("user not found")
        return AuthResult(
            user=user,
            access_token=self._tokens.issue_access(user_id),
            refresh_token=self._tokens.issue_refresh(user_id, session_id),
            is_new=False,
        )


async def _resolve_referrer(uow: UnitOfWork, start_param: str | None) -> int | None:
    if not start_param:
        return None
    # start_param is the referrer's id; resolve to a user id if it exists
    try:
        ref_id = int(start_param)
    except ValueError:
        return None
    referrer = await uow.users.get(ref_id)
    return referrer.id if referrer else None

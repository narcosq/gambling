"""Authentication use cases: Telegram initData → session JWTs, refresh, and 2FA."""

from __future__ import annotations

from app.application.dto import AuthResult, TwoFactorEnrollment
from app.application.ports import (
    Clock,
    SessionActivityStore,
    SessionStore,
    TelegramAuthenticator,
    TokenService,
    UnitOfWork,
    UnitOfWorkFactory,
)
from app.domain import ledger as L
from app.domain.errors import (
    AuthError,
    TwoFactorAlreadyEnabled,
    TwoFactorInvalid,
    TwoFactorNotEnrolled,
)
from app.domain.fairness import generate_client_seed, generate_server_seed, seed_commitment
from app.domain.money import Currency, Money
from app.infrastructure.config import Settings
from app.infrastructure.totp import generate_secret, provisioning_uri
from app.infrastructure.totp import verify as totp_verify


class AuthService:
    def __init__(
        self,
        uow_factory: UnitOfWorkFactory,
        settings: Settings,
        clock: Clock,
        tokens: TokenService,
        sessions: SessionStore,
        telegram: TelegramAuthenticator,
        session_activity: SessionActivityStore | None = None,
    ) -> None:
        self._uow = uow_factory
        self._s = settings
        self._clock = clock
        self._tokens = tokens
        self._sessions = sessions
        self._tg = telegram
        self._activity = session_activity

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
        # Start (or extend) the responsible-gaming play session on sign-in.
        if self._activity is not None:
            await self._activity.touch(user.id, self._clock.now())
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


class TwoFactorService:
    """Manage a user's TOTP second factor (enroll → enable → disable).

    Enrollment stores a *pending* secret; ``enable`` only flips the flag once the
    user proves possession by submitting a current code. ``disable`` likewise
    requires a valid code so a hijacked session cannot silently drop the factor.
    """

    def __init__(self, uow_factory: UnitOfWorkFactory, settings: Settings, clock: Clock) -> None:
        self._uow = uow_factory
        self._s = settings
        self._clock = clock

    async def enroll(self, user_id: int) -> TwoFactorEnrollment:
        async with self._uow() as uow:
            user = await uow.users.get(user_id)
            if user is None:
                raise AuthError("user not found")
            state = await uow.users.get_two_factor(user_id)
            if state.enabled:
                raise TwoFactorAlreadyEnabled()
            secret = generate_secret()
            await uow.users.set_two_factor_secret(user_id, secret)
            await uow.audit.record(
                actor=f"user:{user_id}",
                action="2fa_enroll",
                entity="user",
                entity_id=str(user_id),
                data={},
            )
            await uow.commit()
        account = user.username or f"user{user_id}"
        uri = provisioning_uri(secret, account=account, issuer=self._s.totp_issuer)
        return TwoFactorEnrollment(secret=secret, otpauth_uri=uri)

    async def enable(self, user_id: int, code: str) -> None:
        async with self._uow() as uow:
            state = await uow.users.get_two_factor(user_id)
            if state.enabled:
                raise TwoFactorAlreadyEnabled()
            if state.secret is None:
                raise TwoFactorNotEnrolled()
            if not totp_verify(state.secret, code, at=self._clock.now().timestamp()):
                raise TwoFactorInvalid()
            await uow.users.set_two_factor_enabled(user_id, True)
            await uow.audit.record(
                actor=f"user:{user_id}",
                action="2fa_enable",
                entity="user",
                entity_id=str(user_id),
                data={},
            )
            await uow.commit()

    async def disable(self, user_id: int, code: str) -> None:
        async with self._uow() as uow:
            state = await uow.users.get_two_factor(user_id)
            if not state.enabled or state.secret is None:
                raise TwoFactorNotEnrolled()
            if not totp_verify(state.secret, code, at=self._clock.now().timestamp()):
                raise TwoFactorInvalid()
            await uow.users.set_two_factor_enabled(user_id, False)
            await uow.audit.record(
                actor=f"user:{user_id}",
                action="2fa_disable",
                entity="user",
                entity_id=str(user_id),
                data={},
            )
            await uow.commit()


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

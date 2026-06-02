"""Frozen, validated application settings (Pydantic ``BaseSettings``).

Every variable is documented in ``.env.example`` at the repo root. No secret is
ever committed; they come from the environment / secret store.
"""

from __future__ import annotations

from decimal import Decimal
from functools import lru_cache
from typing import Annotated, Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="AURUM_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        frozen=True,
    )

    # --- environment ---
    env: Literal["local", "test", "staging", "prod"] = "local"
    log_level: str = "INFO"
    log_json: bool = True

    # --- database / redis ---
    database_url: str = "postgresql+asyncpg://aurum:aurum@localhost:5432/aurum"
    redis_url: str = "redis://localhost:6379/0"

    # --- auth ---
    jwt_secret: SecretStr = SecretStr("dev-insecure-change-me-0123456789abcdef")
    jwt_algorithm: str = "HS256"
    access_token_ttl_seconds: int = 900  # 15 min
    refresh_token_ttl_seconds: int = 60 * 60 * 24 * 30  # 30 days
    telegram_bot_token: SecretStr = SecretStr("123456:dev-bot-token")
    # reject initData older than this many seconds (freshness check)
    initdata_max_age_seconds: int = 86400
    # allow a dev bypass so the Mini App can be exercised without a real bot
    allow_insecure_telegram_auth: bool = True
    # static operator/admin token for the /api/admin surface (compared in constant
    # time). MUST be set to a strong value in prod; the dev default is refused there.
    admin_token: SecretStr = SecretStr("aurum-admin-dev-token")
    # key material for at-rest encryption of fairness server seeds (scrypt-derived).
    # Safe to keep a dev default locally; rotate/override via env in any real env.
    seed_enc_key: SecretStr = SecretStr("dev-insecure-seed-enc-key-change-me")

    # --- web / mini app ---
    webapp_url: str = "https://localhost:5173"
    # NoDecode: take the raw env string (e.g. "*" or "a,b") and split it ourselves,
    # instead of pydantic-settings attempting to JSON-decode it.
    cors_origins: Annotated[list[str], NoDecode] = Field(default_factory=lambda: ["*"])
    bot_username: str = "aurum_casino_bot"

    # --- TON / wallet ---
    ton_network: Literal["mainnet", "testnet", "fake"] = "fake"
    ton_api_url: str = "https://testnet.toncenter.com/api/v2"
    ton_api_key: SecretStr = SecretStr("")
    hot_wallet_address: str = "EQAaurumHotWalletAddressPlaceholder000000000000000000"
    hot_wallet_mnemonic: SecretStr = SecretStr("")  # never commit a real one
    usdt_jetton_master: str = "EQUSDTjettonMasterPlaceholder000000000000000000000000"
    # Optionally pin the hot wallet's USDT jetton-wallet address. When empty the
    # adapter resolves it on-chain via get_wallet_address(usdt_jetton_master).
    hot_wallet_jetton_address: str = ""
    # Jetton decimal precision (USDT on TON uses 6). Drives unit<->Money scaling.
    usdt_decimals: int = 6
    deposit_confirmations: int = 12
    withdrawal_confirmations: int = 12
    # A detected, not-yet-credited deposit that the chain stops returning / can no
    # longer confirm for this many seconds is treated as a reorg/orphan and marked
    # ORPHANED (it never credited, so no funds move). Generous default to avoid
    # false positives from transient RPC gaps.
    deposit_orphan_grace_seconds: int = 3600
    # A BROADCAST withdrawal whose tx cannot reach the confirmation threshold within
    # this many seconds is considered a definitive on-chain failure and refunded.
    withdrawal_broadcast_timeout_seconds: int = 7200
    min_deposit: Decimal = Decimal("1")
    min_withdrawal: Decimal = Decimal("10")
    withdrawal_fee: Decimal = Decimal("1")
    # withdrawals at/above this go to the manual-review queue
    withdrawal_review_threshold: Decimal = Decimal("1000")
    # daily on-chain spend cap for the withdrawal processor
    withdrawal_daily_budget: Decimal = Decimal("50000")

    # --- withdrawal security: 2FA step-up + address allow-list ---
    # When true, a user with 2FA enabled must supply a valid TOTP code on every
    # withdrawal. Gating is driven primarily by the per-user ``totp_enabled`` flag;
    # this flag is a non-secret policy toggle for operators.
    require_withdrawal_2fa: bool = False
    # Issuer label shown in the user's authenticator app for the TOTP entry.
    totp_issuer: str = "AURUM"
    # Policy hint: only allow withdrawals to allow-listed addresses. Enforcement is
    # already automatic once a user has >=1 saved address (back-compat preserved).
    require_address_whitelist: bool = False
    # Cool-down (seconds) before a newly saved address may be withdrawn to, blunting
    # account-takeover drain attacks.
    whitelist_cooldown_seconds: int = 86400

    # --- gameplay limits ---
    signup_bonus: Decimal = Decimal("100")
    min_bet: Decimal = Decimal("0.10")
    max_bet: Decimal = Decimal("1000")

    # --- crash engine ---
    crash_betting_seconds: float = 6.0
    crash_tick_ms: int = 100
    crash_growth_rate: float = 0.12  # exp growth coefficient per second of running
    crash_settle_seconds: float = 3.0

    # --- responsible gaming ---
    reality_check_minutes: int = 60
    # A user idle for at least this many seconds is considered to have ended their
    # continuous play session; the next activity starts a fresh session. Bounds how
    # long ``session_minutes`` keeps accruing across a natural break.
    session_idle_timeout_seconds: int = 1800
    # Safety cap on how long a single tracked session is allowed to keep growing
    # (defends the reality-check/session-limit logic against a stuck timestamp).
    session_max_minutes: int = 24 * 60

    # --- AML (anti-money-laundering) ---
    # Master switch: when false, velocity + address-risk routing is skipped entirely
    # (back-compat: withdrawals behave exactly as before this control existed).
    aml_enabled: bool = True
    # Rolling window over which withdrawal velocity is measured.
    withdrawal_velocity_window_hours: int = 24
    # Max number of withdrawals (including the pending one) allowed in the window
    # before a request is routed to manual REVIEW. <= 0 disables the count rule.
    withdrawal_velocity_max_count: int = 5
    # Max summed value of withdrawals (including the pending one) in the window before
    # routing to REVIEW. Empty/unset disables the value rule.
    withdrawal_velocity_max_total: Decimal = Decimal("20000")

    # --- rate limiting ---
    rate_limit_auth_per_min: int = 30
    rate_limit_bet_per_min: int = 120
    rate_limit_withdraw_per_min: int = 10

    # --- observability ---
    sentry_dsn: str = ""
    metrics_enabled: bool = True

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, v: object) -> object:
        if isinstance(v, str):
            return [o.strip() for o in v.split(",") if o.strip()]
        return v

    @property
    def is_prod(self) -> bool:
        return self.env in ("staging", "prod")


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()

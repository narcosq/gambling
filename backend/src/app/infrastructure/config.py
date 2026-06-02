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
    deposit_confirmations: int = 12
    withdrawal_confirmations: int = 12
    min_deposit: Decimal = Decimal("1")
    min_withdrawal: Decimal = Decimal("10")
    withdrawal_fee: Decimal = Decimal("1")
    # withdrawals at/above this go to the manual-review queue
    withdrawal_review_threshold: Decimal = Decimal("1000")
    # daily on-chain spend cap for the withdrawal processor
    withdrawal_daily_budget: Decimal = Decimal("50000")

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

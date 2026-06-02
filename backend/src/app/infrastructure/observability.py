"""Optional Sentry error reporting — a typed no-op when the SDK is absent.

``sentry_sdk`` is *not* a declared dependency: it stays optional, following the
``_signer.py`` pattern. :func:`init_sentry` imports it inside a guard and is a no-op
unless both ``AURUM_SENTRY_DSN`` is set and the SDK imports cleanly. Wiring it into
the API app startup and the worker main therefore never breaks an install that lacks
the extra, and never enables reporting in dev (no DSN, no init).
"""

from __future__ import annotations

from app.infrastructure.config import Settings
from app.infrastructure.logging import get_logger

logger = get_logger("aurum.observability")


def init_sentry(settings: Settings) -> bool:
    """Initialise Sentry iff a DSN is configured and the SDK is importable.

    Returns ``True`` when reporting was enabled, ``False`` otherwise (no DSN, or the
    optional ``sentry_sdk`` extra is not installed). Never raises.
    """
    dsn = settings.sentry_dsn.strip()
    if not dsn:
        return False
    try:
        import sentry_sdk
    except ImportError:
        logger.warning("sentry_sdk_not_installed", note="AURUM_SENTRY_DSN set but SDK absent")
        return False
    try:
        sentry_sdk.init(
            dsn=dsn,
            environment=settings.env,
            traces_sample_rate=0.0,
            send_default_pii=False,
        )
    except Exception as exc:  # pragma: no cover - defensive: never break startup
        logger.warning("sentry_init_failed", error=str(exc))
        return False
    logger.info("sentry_initialized", environment=settings.env)
    return True

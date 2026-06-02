"""Worker process: runs the crash engine + deposit/withdrawal/outbox/reconciliation loops."""

from __future__ import annotations

import asyncio

from app.infrastructure.config import get_settings
from app.infrastructure.container import Container
from app.infrastructure.logging import configure_logging, get_logger
from app.infrastructure.observability import init_sentry
from app.presentation.worker.crash_engine import CrashEngine
from app.presentation.worker.workers import (
    deposit_watcher,
    outbox_relay,
    reality_check_worker,
    reconciliation,
    withdrawal_confirmer,
    withdrawal_processor,
)

logger = get_logger("aurum.worker")


async def main() -> None:
    settings = get_settings()
    configure_logging(settings)
    init_sentry(settings)
    container = Container(settings)
    if not settings.is_prod:
        await container.create_all()

    engine = CrashEngine(container, sleep=asyncio.sleep)
    tasks = [
        asyncio.create_task(engine.run_forever(), name="crash_engine"),
        asyncio.create_task(deposit_watcher(container), name="deposit_watcher"),
        asyncio.create_task(withdrawal_processor(container), name="withdrawal_processor"),
        asyncio.create_task(withdrawal_confirmer(container), name="withdrawal_confirmer"),
        asyncio.create_task(outbox_relay(container), name="outbox_relay"),
        asyncio.create_task(reconciliation(container), name="reconciliation"),
        asyncio.create_task(reality_check_worker(container), name="reality_check_worker"),
    ]
    logger.info("worker_started", tasks=[t.get_name() for t in tasks])
    try:
        await asyncio.gather(*tasks)
    except asyncio.CancelledError:  # pragma: no cover - shutdown path
        pass
    finally:
        for t in tasks:
            t.cancel()
        await container.aclose()
        logger.info("worker_stopped")


def run() -> None:
    asyncio.run(main())


if __name__ == "__main__":
    run()

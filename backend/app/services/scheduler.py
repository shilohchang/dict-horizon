from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta

from app.core.database import SessionLocal
from app.plugins.manager import plugin_manager

logger = logging.getLogger(__name__)

DAILY_CRAWL_HOUR = 7
DAILY_CRAWL_MINUTE = 30

_scheduler_task: asyncio.Task | None = None
_next_run_at: datetime | None = None


def compute_next_daily_run(now: datetime | None = None) -> datetime:
    cur = now or datetime.now()
    target = cur.replace(hour=DAILY_CRAWL_HOUR, minute=DAILY_CRAWL_MINUTE, second=0, microsecond=0)
    if target <= cur:
        target += timedelta(days=1)
    return target


def get_scheduler_status() -> dict[str, str | bool | None]:
    return {
        "enabled": _scheduler_task is not None and not _scheduler_task.done(),
        "schedule_label": f"每日 {DAILY_CRAWL_HOUR:02d}:{DAILY_CRAWL_MINUTE:02d} 自动执行",
        "next_run_at": _next_run_at.isoformat() if _next_run_at else compute_next_daily_run().isoformat(),
    }


def _execute_daily_crawl_sync() -> None:
    db = SessionLocal()
    try:
        plugin_manager.run_all_enabled(db, trigger_mode="scheduled")
    except Exception:
        logger.exception("Scheduled collector plugins crawl failed")
    finally:
        db.close()


async def _daily_loop() -> None:
    global _next_run_at
    while True:
        _next_run_at = compute_next_daily_run()
        delay = max(5.0, (_next_run_at - datetime.now()).total_seconds())
        try:
            await asyncio.sleep(delay)
        except asyncio.CancelledError:
            break
        try:
            await asyncio.to_thread(_execute_daily_crawl_sync)
        except asyncio.CancelledError:
            break
        except Exception:
            logger.exception("Daily SC GGZYJY scheduler iteration error")


def start_daily_scheduler() -> None:
    global _scheduler_task, _next_run_at
    if _scheduler_task is None or _scheduler_task.done():
        _next_run_at = compute_next_daily_run()
        _scheduler_task = asyncio.create_task(_daily_loop())


async def stop_daily_scheduler() -> None:
    global _scheduler_task
    if _scheduler_task is not None and not _scheduler_task.done():
        _scheduler_task.cancel()
        try:
            await _scheduler_task
        except asyncio.CancelledError:
            pass
    _scheduler_task = None

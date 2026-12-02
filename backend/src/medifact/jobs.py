import asyncio
import logging
import sqlite3
import time
from contextlib import suppress

import anyio

from .claim_process import run_claims

logger = logging.getLogger(__name__)


class ClaimWorker:
    def __init__(self, store, settings, extractor=None):
        self.jobs = store.jobs
        self.settings = settings
        self.extractor = extractor or run_claims
        self.wakeups = asyncio.Queue(maxsize=1)
        self.task = None
        self.cancel_scope = None

    @property
    def running(self):
        return self.task is not None and not self.task.done()

    async def start(self):
        await asyncio.to_thread(self.jobs.recover)
        if self.settings.claim_extractor == "rules":
            self.task = asyncio.create_task(self.run(), name="claim-worker")

    def notify(self):
        # Jobs live in SQLite; coalescing notifications cannot drop accepted work.
        with suppress(asyncio.QueueFull):
            self.wakeups.put_nowait(None)

    async def stop(self):
        if self.task is not None:
            if self.cancel_scope is not None:
                # Level cancellation makes AnyIO terminate and reap an active child.
                self.cancel_scope.cancel()
            else:
                self.task.cancel()  # Task has not entered run() yet; no child exists.
            with suppress(asyncio.CancelledError):
                await self.task
        await asyncio.to_thread(self.jobs.recover)

    async def run(self):
        with anyio.CancelScope() as scope:
            self.cancel_scope = scope
            try:
                await self.run_jobs()
            finally:
                self.cancel_scope = None

    async def run_jobs(self):
        while True:
            try:
                job = await asyncio.to_thread(self.jobs.claim_next)
                if job is None:
                    with suppress(TimeoutError):
                        await asyncio.wait_for(self.wakeups.get(), timeout=1)
                        self.wakeups.task_done()
                    continue
                started = time.monotonic()
                candidates, error_code = None, None
                budget = min(
                    self.settings.claim_timeout_seconds,
                    max(0.001, job.expires_at - self.jobs.clock()),
                )
                try:
                    with anyio.fail_after(budget):
                        candidates = await self.extractor(job.text)
                except TimeoutError:
                    error_code = "EXTRACTION_TIMEOUT"
                except Exception:
                    # Provider exceptions may contain input, paths, or credentials.
                    error_code = "EXTRACTION_FAILED"
                duration = max(0, int((time.monotonic() - started) * 1000))
                # Keep this job until its result is persisted or shutdown interrupts it.
                while True:
                    try:
                        await asyncio.to_thread(
                            self.jobs.finish,
                            job,
                            candidates,
                            error_code=error_code,
                            duration_ms=duration,
                        )
                        break
                    except sqlite3.Error:
                        logger.error("Claim result storage temporarily unavailable")
                        await asyncio.sleep(1)
            except sqlite3.Error:
                logger.error("Claim queue storage temporarily unavailable")
                await asyncio.sleep(1)

"""Durable admission and guarded state transitions for claim extraction jobs."""

from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import uuid4

from .claims import EXTRACTOR_VERSION, validate_candidates
from .errors import ApiError
from .schemas import Analysis, Claim, ErrorDetail

MESSAGES = {
    "WORKER_INTERRUPTED": "작업 실행이 중단되었습니다. 다시 시도해 주세요.",
    "EXTRACTION_TIMEOUT": "주장 추출 시간이 초과되었습니다. 다시 시도해 주세요.",
    "EXTRACTION_FAILED": "주장 추출 중 오류가 발생했습니다. 다시 시도해 주세요.",
    "INVALID_EXTRACTION": "추출 결과가 원문과 일치하지 않아 제공할 수 없습니다.",
}


@dataclass(frozen=True)
class ClaimJob:
    analysis_id: str
    run_id: str
    text: str
    expires_at: float


class JobStore:
    def __init__(self, connection, settings, clock):
        self.connection = connection
        self.settings = settings
        self.clock = clock

    @staticmethod
    def save(db, result):
        db.execute(
            "UPDATE analyses SET payload = ? WHERE id = ?",
            (result.model_dump_json(), result.analysis_id),
        )

    def enqueue(self, db, result, request_id, *, retry=False):
        if self.settings.claim_extractor == "disabled":
            raise ApiError(503, "ENGINE_UNAVAILABLE", "주장 추출기가 비활성화되어 있습니다.")
        attempts = 1
        if retry:
            previous = db.execute(
                "SELECT attempts FROM claim_jobs WHERE analysis_id = ?", (result.analysis_id,)
            ).fetchone()
            error = result.claim_extraction_error
            if (
                previous is None
                or result.stages.claim_extraction != "failed"
                or error is None
                or not error.retryable
                or previous["attempts"] >= self.settings.max_claim_attempts
            ):
                raise ApiError(
                    409, "RETRY_NOT_ALLOWED", "현재 재시도할 수 있는 실패 작업이 없습니다."
                )
            attempts = previous["attempts"] + 1
        pending = db.execute(
            "SELECT count(*) FROM claim_jobs j JOIN analyses a ON a.id = j.analysis_id "
            "WHERE j.state IN ('queued', 'running') AND a.expires > ?",
            (self.clock(),),
        ).fetchone()[0]
        if pending >= self.settings.max_pending_jobs:
            raise ApiError(
                429,
                "QUEUE_FULL",
                "분석 대기열이 가득 찼습니다. 잠시 후 다시 시도해 주세요.",
                retryable=True,
            )
        result.stages.claim_extraction = "queued"
        result.claim_extraction_error = None
        result.metadata.extractor_version = EXTRACTOR_VERSION
        result.metadata.started_at = None
        result.metadata.duration_ms = None
        db.execute(
            "INSERT INTO claim_jobs (analysis_id, run_id, state, attempts, request_id) "
            "VALUES (?, ?, 'queued', ?, ?) ON CONFLICT(analysis_id) DO UPDATE SET "
            "run_id = excluded.run_id, state = excluded.state, attempts = excluded.attempts, "
            "request_id = excluded.request_id",
            (result.analysis_id, str(uuid4()), attempts, request_id),
        )
        self.save(db, result)

    def claim_next(self):
        with self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute(
                "SELECT a.payload, a.expires, j.run_id FROM claim_jobs j "
                "JOIN analyses a ON a.id = j.analysis_id "
                "WHERE j.state = 'queued' AND a.expires > ? ORDER BY j.rowid LIMIT 1",
                (self.clock(),),
            ).fetchone()
            if row is None:
                return None
            result = Analysis.model_validate_json(row["payload"])
            result.stages.claim_extraction = "running"
            result.metadata.started_at = datetime.fromtimestamp(self.clock(), UTC)
            self.save(db, result)
            db.execute(
                "UPDATE claim_jobs SET state = 'running' WHERE analysis_id = ?",
                (result.analysis_id,),
            )
            return ClaimJob(result.analysis_id, row["run_id"], result.input.text, row["expires"])

    def fail(self, result, row, code):
        result.stages.claim_extraction = "failed"
        result.claim_extraction_error = ErrorDetail(
            code=code,
            message=MESSAGES[code],
            retryable=code != "INVALID_EXTRACTION"
            and row["attempts"] < self.settings.max_claim_attempts,
            stage="claim_extraction",
            target_id=result.analysis_id,
            request_id=row["request_id"],
        )

    def finish(self, job, candidates=None, *, error_code=None, duration_ms=0):
        with self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute(
                "SELECT a.payload, j.attempts, j.request_id FROM claim_jobs j "
                "JOIN analyses a ON a.id = j.analysis_id "
                "WHERE j.analysis_id = ? AND j.run_id = ? "
                "AND j.state = 'running' AND a.expires > ?",
                (job.analysis_id, job.run_id, self.clock()),
            ).fetchone()
            if row is None:
                return False
            result = Analysis.model_validate_json(row["payload"])
            if error_code is None:
                try:
                    validate_candidates(result.input.text, candidates)
                except (ValueError, TypeError, AttributeError):
                    error_code = "INVALID_EXTRACTION"
            if error_code:
                self.fail(result, row, error_code)
            else:
                result.claims = [
                    Claim(
                        claim_id=str(uuid4()),
                        analysis_id=job.analysis_id,
                        text=c.text,
                        source_sentence=c.source_sentence,
                        source_span=c.source_span,
                        origin="extracted",
                        extraction_method=EXTRACTOR_VERSION,
                    )
                    for c in candidates
                ]
                result.stages.claim_extraction = "succeeded"
                result.claim_extraction_error = None
                result.stages.claim_verification = {
                    c.claim_id: "not_started" for c in result.claims
                }
            result.metadata.duration_ms = duration_ms
            self.save(db, result)
            db.execute(
                "UPDATE claim_jobs SET state = ? WHERE analysis_id = ? AND run_id = ?",
                (result.stages.claim_extraction, job.analysis_id, job.run_id),
            )
            return True

    def recover(self):
        with self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            rows = db.execute(
                "SELECT a.payload, j.attempts, j.request_id FROM claim_jobs j "
                "JOIN analyses a ON a.id = j.analysis_id "
                "WHERE j.state IN ('queued', 'running') AND a.expires > ?",
                (self.clock(),),
            ).fetchall()
            for row in rows:
                result = Analysis.model_validate_json(row["payload"])
                self.fail(result, row, "WORKER_INTERRUPTED")
                self.save(db, result)
                db.execute(
                    "UPDATE claim_jobs SET state = 'failed' WHERE analysis_id = ?",
                    (result.analysis_id,),
                )

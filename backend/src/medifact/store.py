import hashlib
import json
import secrets
import sqlite3
from contextlib import contextmanager

from .analysis import create_analysis, input_fingerprint
from .config import Settings
from .errors import ApiError, not_found
from .job_store import JobStore
from .schemas import Analysis, AnalysisRequest


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


class Store:
    """Short-lived, session-owned snapshots; every write uses a SQLite transaction."""

    def __init__(self, settings: Settings, clock):
        self.settings = settings
        self.clock = clock
        self.jobs = JobStore(self.connection, settings, clock)

    @contextmanager
    def connection(self):
        db = sqlite3.connect(self.settings.database_path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("PRAGMA secure_delete = ON")
        try:
            with db:
                yield db
        finally:
            db.close()

    def initialize(self):
        self.settings.database_path.parent.mkdir(parents=True, exist_ok=True)
        with self.connection() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS sessions (
                    id TEXT PRIMARY KEY, expires REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS analyses (
                    id TEXT PRIMARY KEY, session_id TEXT NOT NULL,
                    payload TEXT NOT NULL, expires REAL NOT NULL
                );
                CREATE INDEX IF NOT EXISTS analyses_session ON analyses(session_id);
                CREATE INDEX IF NOT EXISTS analyses_expiry ON analyses(expires);
                CREATE TABLE IF NOT EXISTS requests (
                    session_id TEXT NOT NULL, key_hash TEXT NOT NULL,
                    fingerprint TEXT NOT NULL, analysis_id TEXT NOT NULL,
                    expires REAL NOT NULL, PRIMARY KEY(session_id, key_hash)
                );
                CREATE TABLE IF NOT EXISTS claim_jobs (
                    analysis_id TEXT PRIMARY KEY REFERENCES analyses(id) ON DELETE CASCADE,
                    run_id TEXT NOT NULL, state TEXT NOT NULL,
                    attempts INTEGER NOT NULL, request_id TEXT NOT NULL
                );
            """)
        self.cleanup()

    def cleanup(self):
        now = self.clock()
        with self.connection() as db:
            db.execute("DELETE FROM analyses WHERE expires <= ?", (now,))
            db.execute("DELETE FROM requests WHERE expires <= ?", (now,))
            db.execute("DELETE FROM sessions WHERE expires <= ?", (now,))

    def session(self, cookie: str | None) -> str:
        self.cleanup()
        with self.connection() as db:
            return self._resolve_session(db, cookie, create=False)

    def _resolve_session(self, db, cookie: str | None, *, create: bool) -> str:
        """Resolve inside the caller's transaction so failed admission rolls back a new session."""
        now = self.clock()
        if cookie and len(cookie) <= 128:
            known = db.execute(
                "SELECT id FROM sessions WHERE id = ? AND expires > ?", (digest(cookie), now)
            ).fetchone()
            if known:
                if create:
                    db.execute(
                        "UPDATE sessions SET expires = ? WHERE id = ?",
                        (now + self.settings.session_seconds, digest(cookie)),
                    )
                return cookie
        if not create:
            raise not_found()
        count = db.execute("SELECT count(*) FROM sessions").fetchone()[0]
        if count >= self.settings.max_sessions:
            raise ApiError(429, "CAPACITY_LIMIT", "요청이 많아 잠시 후 다시 시도해 주세요.")
        token = secrets.token_urlsafe(32)
        db.execute(
            "INSERT INTO sessions VALUES (?, ?)",
            (digest(token), now + self.settings.session_seconds),
        )
        return token

    def get(self, token: str, identifier: str) -> Analysis:
        self.cleanup()
        with self.connection() as db:
            row = db.execute(
                "SELECT payload FROM analyses WHERE id = ? AND session_id = ? AND expires > ?",
                (identifier, digest(token), self.clock()),
            ).fetchone()
        if row is None:
            raise not_found()
        return Analysis.model_validate_json(row["payload"])

    def create(
        self, cookie: str | None, request: AnalysisRequest, request_id: str
    ) -> tuple[Analysis, str]:
        self.cleanup()
        now = self.clock()
        key_hash = digest(request.request_key)
        fingerprint = input_fingerprint(request)
        with self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            token = self._resolve_session(db, cookie, create=True)
            session_id = digest(token)
            session = db.execute(
                "SELECT expires FROM sessions WHERE id = ? AND expires > ?", (session_id, now)
            ).fetchone()
            if session is None:
                raise not_found()
            previous = db.execute(
                "SELECT fingerprint, analysis_id FROM requests "
                "WHERE session_id = ? AND key_hash = ?",
                (session_id, key_hash),
            ).fetchone()
            if previous:
                if previous["fingerprint"] != fingerprint:
                    raise ApiError(409, "REQUEST_KEY_CONFLICT", "다른 입력에 사용한 요청 키입니다.")
                row = db.execute(
                    "SELECT payload FROM analyses WHERE id = ? AND expires > ?",
                    (previous["analysis_id"], now),
                ).fetchone()
                if row is None:
                    raise not_found()
                return Analysis.model_validate_json(row["payload"]), token
            own = db.execute(
                "SELECT count(*) FROM analyses WHERE session_id = ?", (session_id,)
            ).fetchone()[0]
            total = db.execute("SELECT count(*) FROM analyses").fetchone()[0]
            keys = db.execute(
                "SELECT count(*) FROM requests WHERE session_id = ?", (session_id,)
            ).fetchone()[0]
            if (
                own >= self.settings.max_analyses_per_session
                or total >= self.settings.max_analyses
                or keys >= self.settings.max_requests_per_session
            ):
                raise ApiError(429, "CAPACITY_LIMIT", "보관 가능한 분석 수를 초과했습니다.")
            # A snapshot cannot outlive its owning session.
            ttl = min(self.settings.retention_seconds, session["expires"] - now)
            result = create_analysis(request, now, ttl, request_id)
            db.execute(
                "INSERT INTO analyses VALUES (?, ?, ?, ?)",
                (
                    result.analysis_id,
                    session_id,
                    result.model_dump_json(),
                    result.expires_at.timestamp(),
                ),
            )
            db.execute(
                "INSERT INTO requests VALUES (?, ?, ?, ?, ?)",
                (
                    session_id,
                    key_hash,
                    fingerprint,
                    result.analysis_id,
                    session["expires"],
                ),
            )
            if request.input_mode == "article" and self.settings.claim_extractor == "rules":
                self.jobs.enqueue(db, result, request_id)
            return result, token

    def retry_claims(self, cookie, identifier, request, request_id):
        self.cleanup()
        now = self.clock()
        fingerprint = digest(json.dumps(["retry", identifier, request.stage, request.target_id]))
        key_hash = digest(request.request_key)
        with self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            token = self._resolve_session(db, cookie, create=False)
            session_id = digest(token)
            row = db.execute(
                "SELECT payload FROM analyses WHERE id = ? AND session_id = ? AND expires > ?",
                (identifier, session_id, now),
            ).fetchone()
            if row is None:
                raise not_found()
            result = Analysis.model_validate_json(row["payload"])
            previous = db.execute(
                "SELECT fingerprint FROM requests WHERE session_id = ? AND key_hash = ?",
                (session_id, key_hash),
            ).fetchone()
            if previous:
                if previous["fingerprint"] != fingerprint:
                    raise ApiError(409, "REQUEST_KEY_CONFLICT", "다른 요청에 사용한 요청 키입니다.")
                return result
            if request.stage != "claim_extraction" or request.target_id != identifier:
                raise ApiError(
                    409, "RETRY_NOT_ALLOWED", "현재 재시도할 수 있는 실패 작업이 없습니다."
                )
            keys = db.execute(
                "SELECT count(*) FROM requests WHERE session_id = ?", (session_id,)
            ).fetchone()[0]
            if keys >= self.settings.max_requests_per_session:
                raise ApiError(429, "CAPACITY_LIMIT", "요청 키 보관 한도를 초과했습니다.")
            self.jobs.enqueue(db, result, request_id, retry=True)
            expires = db.execute(
                "SELECT expires FROM sessions WHERE id = ?", (session_id,)
            ).fetchone()[0]
            db.execute(
                "INSERT INTO requests VALUES (?, ?, ?, ?, ?)",
                (session_id, key_hash, fingerprint, identifier, expires),
            )
            return result

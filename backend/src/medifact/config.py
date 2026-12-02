import math
import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    database_path: Path = Path(".local/medifact.sqlite3")
    secure_cookie: bool = False
    retention_seconds: int = 3600
    session_seconds: int = 86400
    cleanup_interval: float = 30
    max_analyses_per_session: int = 20
    max_analyses: int = 1000
    max_sessions: int = 2000
    max_requests_per_session: int = 500
    claim_extractor: str = "rules"
    max_pending_jobs: int = 100
    claim_timeout_seconds: float = 10
    max_claim_attempts: int = 3

    def __post_init__(self):
        if self.claim_extractor not in {"rules", "disabled"}:
            raise ValueError("MEDIFACT_CLAIM_EXTRACTOR must be rules or disabled")
        if not 1 <= self.max_pending_jobs <= 1000:
            raise ValueError("MEDIFACT_MAX_PENDING_JOBS must be between 1 and 1000")
        if (
            not math.isfinite(self.claim_timeout_seconds)
            or not 0.1 <= self.claim_timeout_seconds <= 120
        ):
            raise ValueError("MEDIFACT_CLAIM_TIMEOUT_SECONDS must be between 0.1 and 120")
        if not 1 <= self.max_claim_attempts <= 5:
            raise ValueError("MEDIFACT_MAX_CLAIM_ATTEMPTS must be between 1 and 5")

    @classmethod
    def from_env(cls) -> "Settings":
        secure = os.getenv("MEDIFACT_SECURE_COOKIE", "false").lower()
        if secure not in {"true", "false"}:
            raise ValueError("MEDIFACT_SECURE_COOKIE must be true or false")
        return cls(
            database_path=Path(os.getenv("MEDIFACT_DATABASE_PATH", ".local/medifact.sqlite3")),
            secure_cookie=secure == "true",
            claim_extractor=os.getenv("MEDIFACT_CLAIM_EXTRACTOR", "rules"),
            max_pending_jobs=int(os.getenv("MEDIFACT_MAX_PENDING_JOBS", "100")),
            claim_timeout_seconds=float(os.getenv("MEDIFACT_CLAIM_TIMEOUT_SECONDS", "10")),
            max_claim_attempts=int(os.getenv("MEDIFACT_MAX_CLAIM_ATTEMPTS", "3")),
        )

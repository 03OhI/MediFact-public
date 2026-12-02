import ipaddress
import re
from datetime import datetime
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Status = Literal[
    "not_started",
    "queued",
    "running",
    "succeeded",
    "failed",
    "unavailable",
    "not_applicable",
    "partial",
]
StyleType = Literal["광고성", "자극성", "낚시성"]
RequestKey = Annotated[str, Field(min_length=1, max_length=128, pattern=r"^[!-~]+$")]
HANGUL = re.compile(r"[가-힣ㄱ-ㅎㅏ-ㅣ\u1100-\u11ff]")


def normalize_text(value: str) -> str:
    # Do not collapse whitespace: claim source spans refer to this exact snapshot.
    value.encode("utf-8")  # Reject lone UTF-16 surrogates before storage/JSON serialization.
    return value.replace("\r\n", "\n").replace("\r", "\n")


def validate_url(value: str) -> str:
    if not value or len(value) > 2048 or any(c.isspace() for c in value):
        raise ValueError("Invalid URL")
    value.encode("utf-8")
    parsed = urlsplit(value)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise ValueError("HTTP(S) URL required")
    if parsed.username is not None or parsed.password is not None or "\\" in value:
        raise ValueError("Invalid URL authority")
    _ = parsed.port  # Validate malformed/out-of-range ports.
    host = parsed.hostname.rstrip(".").lower()
    if host == "localhost" or host.endswith((".localhost", ".local", ".internal")):
        raise ValueError("Public URL required")
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        if "." not in host or not re.fullmatch(r"[a-zA-Z0-9.\-]+", host.encode("idna").decode()):
            raise ValueError("Invalid hostname") from None
    else:
        if not address.is_global:
            raise ValueError("Public URL required")
    return value


class RequestModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class AnalysisRequest(RequestModel):
    input_mode: Literal["article", "claim"]
    source_type: Literal["url", "paste"]
    title: str | None = None
    text: str
    source_url: str | None = None
    request_key: RequestKey

    @field_validator("title", "text")
    @classmethod
    def normalize(cls, value):
        return normalize_text(value) if value is not None else None

    @field_validator("source_url")
    @classmethod
    def url(cls, value):
        return validate_url(value) if value is not None else None

    @model_validator(mode="after")
    def validate_input(self):
        limit = 20_000 if self.input_mode == "article" else 500
        if not self.text.strip() or len(self.text) > limit:
            raise ValueError("Invalid text length")
        if self.title is not None and len(self.title) > 300:
            raise ValueError("Invalid title length")
        if self.input_mode == "claim" and (self.title or self.source_type != "paste"):
            raise ValueError("Direct claim requires paste input without title")
        if self.source_type == "url" and self.source_url is None:
            raise ValueError("Source URL required")
        letters = sum(c.isalpha() for c in self.text)
        if not letters or len(HANGUL.findall(self.text)) / letters < 0.2:
            raise ValueError("Korean input required")
        return self


class ExtractionRequest(RequestModel):
    url: str
    request_key: RequestKey

    @field_validator("url")
    @classmethod
    def check_url(cls, value):
        return validate_url(value)


class VerificationRequest(RequestModel):
    claim_ids: list[str] = Field(min_length=1, max_length=3)
    request_key: RequestKey

    @field_validator("claim_ids")
    @classmethod
    def unique_ids(cls, values):
        if len(set(values)) != len(values) or any(not v or len(v) > 64 for v in values):
            raise ValueError("Invalid claim IDs")
        return values


class RetryRequest(RequestModel):
    stage: Literal["style", "claim_extraction", "claim_verification"]
    target_id: str = Field(min_length=1, max_length=64)
    request_key: RequestKey


class ErrorDetail(BaseModel):
    code: str
    message: str
    retryable: bool = False
    stage: str = "request"
    target_id: str | None = None
    request_id: str


class ErrorResponse(BaseModel):
    error: ErrorDetail


class InputSnapshot(BaseModel):
    model_config = ConfigDict(frozen=True)
    analysis_id: str
    input_mode: Literal["article", "claim"]
    source_type: Literal["url", "paste"]
    title: str | None
    text: str
    source_url: str | None
    content_hash: str
    created_at: datetime


class Claim(BaseModel):
    claim_id: str
    analysis_id: str
    text: str
    source_sentence: str | None = None
    source_span: tuple[int, int] | None = None
    origin: Literal["direct", "extracted"]
    extraction_method: str


class StyleResult(BaseModel):
    type: StyleType
    status: Status
    score: float | None = None
    threshold: float | None = None
    detected: bool | None = None
    model_version: str | None = None
    processed_excerpt: str | None = None
    truncated: bool | None = None
    title_included: bool | None = None
    error: ErrorDetail | None = None


class FactResult(BaseModel):
    claim_id: str
    status: Status
    category: Literal["supported", "scope_exceeded", "refuted", "abstained"] | None = None
    abstain_reason: Literal["not_found", "inconclusive", "tied"] | None = None
    mixed: bool = False
    explanation_ko: str | None = None
    evidence: list[dict] = Field(default_factory=list)
    scope_exceeded: list[dict] = Field(default_factory=list)
    error: ErrorDetail | None = None


class Stages(BaseModel):
    style: Status
    claim_extraction: Status
    claim_verification: dict[str, Status] = Field(default_factory=dict)


class RunMetadata(BaseModel):
    engine_version: str = "claim-jobs-0.2.0"
    extractor_version: str | None = None
    style_model_versions: dict[str, str] = Field(default_factory=dict)
    tokenizer_version: str | None = None
    reader_version: str | None = None
    rule_version: str | None = None
    corpus_version: str | None = None
    llm_identifier: str | None = None
    searched_count: int = 0
    reviewed_count: int = 0
    started_at: datetime | None = None
    duration_ms: int | None = None


class Analysis(BaseModel):
    analysis_id: str
    input: InputSnapshot
    claims: list[Claim] = Field(default_factory=list)
    selected_claim_ids: list[str] = Field(default_factory=list)
    stages: Stages
    claim_extraction_error: ErrorDetail | None = None
    style_results: list[StyleResult] = Field(default_factory=list)
    fact_results: list[FactResult] = Field(default_factory=list)
    expires_at: datetime
    metadata: RunMetadata = Field(default_factory=RunMetadata)


class AnalysisAccepted(BaseModel):
    analysis_id: str
    expires_at: datetime

import hashlib
import json
from datetime import UTC, datetime
from uuid import uuid4

from .schemas import (
    Analysis,
    AnalysisRequest,
    Claim,
    ErrorDetail,
    FactResult,
    InputSnapshot,
    Stages,
    StyleResult,
)


def input_fingerprint(request: AnalysisRequest) -> str:
    payload = request.model_dump(exclude={"request_key"})
    encoded = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(encoded.encode()).hexdigest()


def create_analysis(request: AnalysisRequest, now: float, ttl: float, request_id: str) -> Analysis:
    identifier = str(uuid4())
    snapshot = InputSnapshot(
        analysis_id=identifier,
        **request.model_dump(exclude={"request_key"}),
        content_hash=input_fingerprint(request),
        created_at=datetime.fromtimestamp(now, UTC),
    )

    def unavailable(stage: str, target: str | None = None) -> ErrorDetail:
        return ErrorDetail(
            code="ENGINE_UNAVAILABLE",
            message="분석 엔진이 아직 연결되지 않았습니다.",
            stage=stage,
            target_id=target,
            request_id=request_id,
        )

    result = Analysis(
        analysis_id=identifier,
        input=snapshot,
        stages=Stages(style="unavailable", claim_extraction="unavailable"),
        expires_at=datetime.fromtimestamp(now + ttl, UTC),
    )
    if request.input_mode == "article":
        result.claim_extraction_error = unavailable("claim_extraction", identifier)
        result.style_results = [
            StyleResult(type=kind, status="unavailable", error=unavailable("style", kind))
            for kind in ("광고성", "자극성", "낚시성")
        ]
    else:
        claim = Claim(
            claim_id=str(uuid4()),
            analysis_id=identifier,
            text=request.text,
            origin="direct",
            extraction_method="direct_input",
        )
        result.claims = [claim]
        result.selected_claim_ids = [claim.claim_id]
        result.stages = Stages(
            style="not_applicable",
            claim_extraction="not_applicable",
            claim_verification={claim.claim_id: "unavailable"},
        )
        result.fact_results = [
            FactResult(
                claim_id=claim.claim_id,
                status="unavailable",
                error=unavailable("claim_verification", claim.claim_id),
            )
        ]
    return result

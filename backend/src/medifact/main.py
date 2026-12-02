import asyncio
import logging
import sqlite3
import time
from contextlib import asynccontextmanager, suppress
from uuid import uuid4

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.openapi.utils import get_openapi
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from .config import Settings
from .errors import ApiError, not_found
from .jobs import ClaimWorker
from .schemas import (
    Analysis,
    AnalysisAccepted,
    AnalysisRequest,
    ErrorDetail,
    ErrorResponse,
    ExtractionRequest,
    RetryRequest,
    VerificationRequest,
)
from .store import Store

logger = logging.getLogger(__name__)
COOKIE = "medifact_session"


def error_response(request: Request, error: ApiError) -> JSONResponse:
    detail = ErrorDetail(
        code=error.code,
        message=error.message,
        retryable=error.retryable,
        request_id=request.state.request_id,
    )
    return JSONResponse(status_code=error.status, content={"error": detail.model_dump()})


def create_app(settings=None, clock=None, extractor=None) -> FastAPI:
    settings = settings or Settings.from_env()
    store = Store(settings, clock or time.time)
    worker = ClaimWorker(store, settings, extractor)

    async def cleanup_loop():
        while True:
            await asyncio.sleep(settings.cleanup_interval)
            try:
                await asyncio.to_thread(store.cleanup)
            except sqlite3.Error:
                logger.error("Temporary data cleanup failed")  # Never log article payloads.

    @asynccontextmanager
    async def lifespan(app):
        await asyncio.to_thread(store.initialize)
        await worker.start()
        cleanup_task = asyncio.create_task(cleanup_loop())
        try:
            yield
        finally:
            await worker.stop()
            cleanup_task.cancel()
            with suppress(asyncio.CancelledError):
                await cleanup_task

    app = FastAPI(title="MediFact API", version="0.2.0", lifespan=lifespan)

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        request.state.request_id = str(uuid4())
        response = await call_next(request)
        response.headers["X-Request-ID"] = request.state.request_id
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(ApiError)
    async def handle_error(request: Request, exc: ApiError):
        return error_response(request, exc)

    @app.exception_handler(RequestValidationError)
    async def invalid_input(request: Request, exc: RequestValidationError):
        return error_response(
            request,
            ApiError(400, "INVALID_INPUT", "입력 형식·길이·한국어 지원 범위를 확인해 주세요."),
        )

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException):
        messages = {
            400: ("INVALID_INPUT", "요청 본문과 입력 형식을 확인해 주세요."),
            404: ("NOT_FOUND", "요청한 경로를 찾을 수 없습니다."),
            405: ("METHOD_NOT_ALLOWED", "이 경로에서 지원하지 않는 요청 방식입니다."),
        }
        code, message = messages.get(exc.status_code, ("HTTP_ERROR", "요청을 처리할 수 없습니다."))
        response = error_response(request, ApiError(exc.status_code, code, message))
        if exc.headers:
            response.headers.update(exc.headers)
        return response

    @app.exception_handler(sqlite3.Error)
    async def database_error(request: Request, exc: sqlite3.Error):
        return error_response(
            request,
            ApiError(503, "STORAGE_UNAVAILABLE", "현재 요청을 처리할 수 없습니다.", retryable=True),
        )

    errors = {code: {"model": ErrorResponse} for code in (400, 404, 409, 429, 503)}

    def owned(request: Request, identifier: str) -> Analysis:
        token = store.session(request.cookies.get(COOKIE))
        return store.get(token, identifier)

    @app.get("/health")
    def health():
        return {
            "status": "ok"
            if settings.claim_extractor == "disabled" or worker.running
            else "degraded",
            "capabilities": {
                "article_extraction": False,
                "style": False,
                "claim_extraction": settings.claim_extractor == "rules" and worker.running,
                "claim_verification": False,
            },
        }

    @app.post("/api/analyses", status_code=202, response_model=AnalysisAccepted, responses=errors)
    async def new_analysis(body: AnalysisRequest, request: Request, response: Response):
        result, token = await asyncio.to_thread(
            store.create, request.cookies.get(COOKIE), body, request.state.request_id
        )
        worker.notify()
        response.set_cookie(
            COOKIE,
            token,
            httponly=True,
            secure=settings.secure_cookie,
            samesite="strict",
            max_age=settings.session_seconds,
            path="/",
        )
        return AnalysisAccepted(analysis_id=result.analysis_id, expires_at=result.expires_at)

    @app.get("/api/analyses/{analysis_id}", response_model=Analysis, responses=errors)
    def get_analysis(analysis_id: str, request: Request):
        return owned(request, analysis_id)

    @app.post("/api/article-extractions", responses=errors)
    def extract_article(body: ExtractionRequest):
        raise ApiError(503, "EXTRACTION_UNAVAILABLE", "기사 가져오기가 아직 준비되지 않았습니다.")

    @app.get("/api/article-extractions/{extraction_id}", responses=errors)
    def get_extraction(extraction_id: str):
        raise not_found()

    @app.post("/api/analyses/{analysis_id}/verifications", responses=errors)
    def verify(analysis_id: str, body: VerificationRequest, request: Request):
        result = owned(request, analysis_id)
        if not set(body.claim_ids).issubset({claim.claim_id for claim in result.claims}):
            raise ApiError(400, "INVALID_CLAIM_SELECTION", "현재 분석의 주장을 선택해 주세요.")
        raise ApiError(503, "ENGINE_UNAVAILABLE", "문헌 검증 엔진이 아직 연결되지 않았습니다.")

    @app.post(
        "/api/analyses/{analysis_id}/retries",
        status_code=202,
        response_model=AnalysisAccepted,
        responses=errors,
    )
    async def retry(analysis_id: str, body: RetryRequest, request: Request):
        result = await asyncio.to_thread(
            store.retry_claims,
            request.cookies.get(COOKIE),
            analysis_id,
            body,
            request.state.request_id,
        )
        worker.notify()
        return AnalysisAccepted(analysis_id=result.analysis_id, expires_at=result.expires_at)

    def openapi():
        if app.openapi_schema is None:
            schema = get_openapi(title=app.title, version=app.version, routes=app.routes)
            for path in schema["paths"].values():
                for operation in path.values():
                    operation.get("responses", {}).pop("422", None)
            app.openapi_schema = schema
        return app.openapi_schema

    app.openapi = openapi

    return app

import asyncio
import json
import socket
import sqlite3
import sys
import time
from contextlib import asynccontextmanager
from uuid import uuid4

import httpx
import pytest
from job_helpers import controlled_extractor

from medifact.claim_process import run_claims
from medifact.claims import EXTRACTOR_VERSION, extract_claims
from medifact.config import Settings
from medifact.errors import ApiError
from medifact.main import create_app
from medifact.schemas import AnalysisRequest, RetryRequest
from medifact.store import Store

pytestmark = pytest.mark.anyio
TEXT = "규칙적인 운동은 혈압 개선에 도움을 줄 수 있다."


def payload(text=TEXT, **kwargs):
    return dict(
        input_mode="article", source_type="paste", text=text, request_key=str(uuid4()), **kwargs
    )


@asynccontextmanager
async def service(tmp_path, **options):
    settings = Settings(database_path=tmp_path / "jobs.sqlite3", **options)
    app = create_app(settings=settings, extractor=controlled_extractor)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            yield client, app, settings


async def wait_for(client, path, statuses=("succeeded", "failed")):
    async with asyncio.timeout(15):
        while True:
            response = await client.get(path)
            assert response.status_code == 200, response.text
            data = response.json()
            if data["stages"]["claim_extraction"] in statuses:
                return data
            await asyncio.sleep(0.02)


async def test_default_service_extracts_valid_unselected_candidates(tmp_path):
    async with service(tmp_path) as (client, app, settings):
        health = (await client.get("/health")).json()
        assert health["capabilities"]["claim_extraction"] is True
        body = payload("🙂 소식입니다.\r\n" + TEXT + "\r\n" + TEXT)
        accepted = await client.post("/api/analyses", json=body)
        assert accepted.status_code == 202
        path = "/api/analyses/" + accepted.json()["analysis_id"]
        data = await wait_for(client, path)
        assert data["stages"]["claim_extraction"] == "succeeded"
        assert data["stages"]["style"] == "unavailable"
        assert len(data["claims"]) == 2
        assert data["selected_claim_ids"] == [] and data["fact_results"] == []
        assert data["claim_extraction_error"] is None
        assert data["metadata"]["extractor_version"] == EXTRACTOR_VERSION
        assert data["metadata"]["duration_ms"] >= 0
        assert data["metadata"]["llm_identifier"] is None
        assert len({tuple(c["source_span"]) for c in data["claims"]}) == 2
        for claim in data["claims"]:
            start, end = claim["source_span"]
            assert data["input"]["text"][start:end] == claim["source_sentence"]
            assert claim["extraction_method"] == EXTRACTOR_VERSION
            assert data["stages"]["claim_verification"][claim["claim_id"]] == "not_started"
        assert (
            await client.post(
                path + "/verifications",
                json={"claim_ids": [data["claims"][0]["claim_id"]], "request_key": "verify"},
            )
        ).status_code == 503
        assert (await client.post("/api/analyses", json=body)).json() == accepted.json()


async def test_empty_candidates_are_success_and_direct_claim_skips_queue(tmp_path):
    async with service(tmp_path) as (client, app, settings):
        response = await client.post("/api/analyses", json=payload("오늘 도서관에서 책을 읽었다."))
        data = await wait_for(client, "/api/analyses/" + response.json()["analysis_id"])
        assert data["stages"]["claim_extraction"] == "succeeded" and data["claims"] == []
        direct = payload()
        direct["input_mode"] = "claim"
        response = await client.post("/api/analyses", json=direct)
        data = (await client.get("/api/analyses/" + response.json()["analysis_id"])).json()
        assert data["stages"]["claim_extraction"] == "not_applicable"
        with sqlite3.connect(settings.database_path) as db:
            assert db.execute("SELECT count(*) FROM claim_jobs").fetchone()[0] == 1


async def test_full_queue_rolls_back_new_session_and_preserves_duplicate(tmp_path):
    async with service(tmp_path, max_pending_jobs=1) as (client, app, settings):
        body = payload("지연 " + TEXT)
        first = await client.post("/api/analyses", json=body)
        assert first.status_code == 202
        duplicate = await client.post("/api/analyses", json=body)
        assert duplicate.json() == first.json()
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as stranger:
            full = await stranger.post("/api/analyses", json=payload())
            assert full.status_code == 429 and full.json()["error"]["code"] == "QUEUE_FULL"
            assert "medifact_session" not in full.cookies
        with sqlite3.connect(settings.database_path) as db:
            for table in ("analyses", "sessions", "requests", "claim_jobs"):
                assert db.execute(f"SELECT count(*) FROM {table}").fetchone()[0] == 1


async def test_timeout_does_not_block_api_or_next_job(tmp_path):
    async with service(tmp_path, claim_timeout_seconds=2) as (client, app, settings):
        slow = await client.post("/api/analyses", json=payload("지연 " + TEXT))
        path = "/api/analyses/" + slow.json()["analysis_id"]
        await wait_for(client, path, ("running",))
        assert (await client.get("/health")).status_code == 200
        normal = await client.post("/api/analyses", json=payload())
        failed = await wait_for(client, path)
        assert failed["claim_extraction_error"]["code"] == "EXTRACTION_TIMEOUT"
        assert failed["claim_extraction_error"]["retryable"] is True
        data = await wait_for(client, "/api/analyses/" + normal.json()["analysis_id"])
        assert data["stages"]["claim_extraction"] == "succeeded"


@pytest.mark.parametrize(
    "prefix,code,retryable",
    [("오류", "EXTRACTION_FAILED", True), ("불일치", "INVALID_EXTRACTION", False)],
)
async def test_error_payload_is_safe_and_invalid_spans_fail(tmp_path, prefix, code, retryable):
    async with service(tmp_path) as (client, app, settings):
        response = await client.post("/api/analyses", json=payload(prefix + " " + TEXT))
        data = await wait_for(client, "/api/analyses/" + response.json()["analysis_id"])
        assert data["stages"]["claim_extraction"] == "failed" and data["claims"] == []
        assert data["claim_extraction_error"]["code"] == code
        assert data["claim_extraction_error"]["retryable"] is retryable
        assert "private upstream" not in str(data)


async def test_retry_is_owned_idempotent_limited_and_keeps_expiry(tmp_path):
    async with service(tmp_path, max_claim_attempts=2) as (client, app, settings):
        response = await client.post("/api/analyses", json=payload("오류 " + TEXT))
        identifier = response.json()["analysis_id"]
        path = "/api/analyses/" + identifier
        before = await wait_for(client, path)
        retry = {"stage": "claim_extraction", "target_id": identifier, "request_key": "retry-1"}
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as stranger:
            assert (await stranger.post(path + "/retries", json=retry)).status_code == 404
        responses = await asyncio.gather(
            *[client.post(path + "/retries", json=retry) for _ in range(4)]
        )
        assert all(r.status_code == 202 for r in responses)
        after = await wait_for(client, path)
        assert after["expires_at"] == before["expires_at"]
        assert after["claim_extraction_error"]["retryable"] is False
        retry["request_key"] = "retry-2"
        assert (await client.post(path + "/retries", json=retry)).status_code == 409
        body = payload()
        body["request_key"] = "retry-1"
        assert (await client.post("/api/analyses", json=body)).status_code == 409
        with sqlite3.connect(settings.database_path) as db:
            assert db.execute("SELECT attempts FROM claim_jobs").fetchone()[0] == 2


@pytest.mark.parametrize("running", [False, True])
async def test_restart_marks_unfinished_jobs_failed_without_auto_replay(tmp_path, running):
    settings = Settings(database_path=tmp_path / "restart.sqlite3")
    store = Store(settings, time.time)
    store.initialize()
    result, token = store.create(None, AnalysisRequest(**payload()), "test-request")
    if running:
        assert store.jobs.claim_next() is not None
    app = create_app(settings=settings)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            client.cookies.set("medifact_session", token)
            path = "/api/analyses/" + result.analysis_id
            data = (await client.get(path)).json()
            assert data["claim_extraction_error"]["code"] == "WORKER_INTERRUPTED"
            assert data["stages"]["claim_extraction"] == "failed"
            retry = {
                "stage": "claim_extraction",
                "target_id": result.analysis_id,
                "request_key": "restart",
            }
            assert (await client.post(path + "/retries", json=retry)).status_code == 202
            assert (await wait_for(client, path))["stages"]["claim_extraction"] == "succeeded"


async def test_expiry_and_stale_run_cannot_restore_results(tmp_path):
    clock = [time.time()]
    settings = Settings(database_path=tmp_path / "late.sqlite3", retention_seconds=5)
    store = Store(settings, lambda: clock[0])
    store.initialize()
    result, token = store.create(None, AnalysisRequest(**payload()), "request")
    job = store.jobs.claim_next()
    assert job is not None
    store.jobs.recover()
    assert store.jobs.finish(job, extract_claims(TEXT), duration_ms=1) is False
    store.retry_claims(
        token,
        result.analysis_id,
        RetryRequest(
            stage="claim_extraction", target_id=result.analysis_id, request_key="new-attempt"
        ),
        "retry-request",
    )
    current_job = store.jobs.claim_next()
    assert current_job.run_id != job.run_id
    assert store.jobs.finish(job, extract_claims(TEXT), duration_ms=1) is False
    clock[0] += 6
    assert store.jobs.finish(current_job, extract_claims(TEXT), duration_ms=1) is False
    store.cleanup()
    with sqlite3.connect(settings.database_path) as db:
        assert db.execute("SELECT count(*) FROM analyses").fetchone()[0] == 0
        assert db.execute("SELECT count(*) FROM claim_jobs").fetchone()[0] == 0


async def test_failed_retry_admission_does_not_consume_key_or_attempt(tmp_path):
    settings = Settings(database_path=tmp_path / "retry-capacity.sqlite3", max_pending_jobs=1)
    store = Store(settings, time.time)
    store.initialize()
    result, token = store.create(None, AnalysisRequest(**payload()), "first")
    job = store.jobs.claim_next()
    store.jobs.finish(job, error_code="EXTRACTION_FAILED")
    store.create(token, AnalysisRequest(**payload()), "second")
    request = RetryRequest(
        stage="claim_extraction", target_id=result.analysis_id, request_key="retry"
    )
    with pytest.raises(ApiError) as exc:
        store.retry_claims(token, result.analysis_id, request, "retry-full")
    assert exc.value.code == "QUEUE_FULL"
    with sqlite3.connect(settings.database_path) as db:
        assert db.execute("SELECT count(*) FROM requests").fetchone()[0] == 2
        assert (
            db.execute(
                "SELECT attempts FROM claim_jobs WHERE analysis_id = ?", (result.analysis_id,)
            ).fetchone()[0]
            == 1
        )
    other = store.jobs.claim_next()
    store.jobs.finish(other, extract_claims(TEXT))
    accepted = store.retry_claims(token, result.analysis_id, request, "retry-accepted")
    assert accepted.stages.claim_extraction == "queued"


async def test_shutdown_terminates_active_child_and_records_interruption(tmp_path):
    marker = tmp_path / "child-started"
    settings = Settings(database_path=tmp_path / "shutdown.sqlite3", claim_timeout_seconds=30)

    async def blocking_extractor(text):
        return await run_claims(
            text,
            command=[
                sys.executable,
                "-c",
                "import sys, time, socket; from pathlib import Path; "
                "sock = socket.socket(); sock.bind(('127.0.0.1', 0)); sock.listen(); "
                "Path(sys.argv[1]).write_text(str(sock.getsockname()[1])); time.sleep(10)",
                str(marker),
            ],
        )

    app = create_app(settings=settings, extractor=blocking_extractor)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            accepted = await client.post("/api/analyses", json=payload())
            assert accepted.status_code == 202
            async with asyncio.timeout(5):
                while not marker.exists():
                    await asyncio.sleep(0.02)
            shutdown_started = time.monotonic()
    assert time.monotonic() - shutdown_started < 2
    # The child's listening socket must be gone, not merely detached from the worker.
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", int(marker.read_text())))
    with sqlite3.connect(settings.database_path) as db:
        result = json.loads(db.execute("SELECT payload FROM analyses").fetchone()[0])
        assert result["stages"]["claim_extraction"] == "failed"
        assert result["claim_extraction_error"]["code"] == "WORKER_INTERRUPTED"


@pytest.mark.parametrize(
    "name,value",
    [
        ("MEDIFACT_MAX_PENDING_JOBS", "0"),
        ("MEDIFACT_CLAIM_TIMEOUT_SECONDS", "nan"),
        ("MEDIFACT_CLAIM_TIMEOUT_SECONDS", "-1"),
        ("MEDIFACT_MAX_CLAIM_ATTEMPTS", "0"),
        ("MEDIFACT_CLAIM_EXTRACTOR", "imaginary-model"),
    ],
)
async def test_invalid_worker_configuration_fails_startup(monkeypatch, name, value):
    monkeypatch.setenv(name, value)
    with pytest.raises(ValueError):
        Settings.from_env()

import asyncio
import json
import os
import sqlite3
from uuid import uuid4

import httpx
import pytest

from medifact.config import Settings
from medifact.main import create_app

pytestmark = pytest.mark.anyio


def article(**changes):
    return {
        "input_mode": "article",
        "source_type": "paste",
        "title": "건강 연구 소식",
        "text": "규칙적인 운동이 혈압 개선에 도움을 줄 수 있다는 연구가 발표됐다.",
        "request_key": str(uuid4()),
        **changes,
    }


async def submit(client, **changes):
    response = await client.post(
        "/api/analyses",
        content=json.dumps(article(**changes)),
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 202, response.text
    result = await client.get(f"/api/analyses/{response.json()['analysis_id']}")
    assert result.status_code == 200
    return result.json()


async def test_article_snapshot_is_preserved_without_fabricated_analysis(client):
    data = await submit(client)
    assert data["input"]["text"] == article()["text"]
    assert data["input"]["source_url"] is None
    assert data["stages"]["claim_extraction"] == "unavailable"
    assert data["stages"]["style"] == "unavailable"
    assert data["claims"] == []
    assert data["selected_claim_ids"] == []
    assert {row["type"] for row in data["style_results"]} == {"광고성", "자극성", "낚시성"}
    for row in data["style_results"]:
        assert row["status"] == "unavailable"
        assert row["score"] is None
        assert row["detected"] is None
    assert data["fact_results"] == []
    assert data["metadata"]["llm_identifier"] is None


async def test_direct_claim_skips_style_and_has_no_invented_source_span(client):
    data = await submit(client, input_mode="claim", title=None)
    assert data["stages"]["style"] == "not_applicable"
    assert data["stages"]["claim_extraction"] == "not_applicable"
    assert data["style_results"] == []
    claim = data["claims"][0]
    assert claim["origin"] == "direct"
    assert claim["source_span"] is None
    assert claim["source_sentence"] is None
    assert data["selected_claim_ids"] == [claim["claim_id"]]
    assert data["fact_results"][0]["category"] is None
    assert data["fact_results"][0]["status"] == "unavailable"


@pytest.mark.parametrize(
    "changes",
    [
        {"text": "  \r\n\t"},
        {"text": "가" * 20_001},
        {"title": "가" * 301},
        {"input_mode": "claim", "text": "가" * 501, "title": None},
        {"input_mode": "unknown"},
        {"source_type": "file"},
        {"text": 123},
        {"text": None},
        {"text": "Exercise may help lower blood pressure."},
        {"request_key": ""},
        {"request_key": "x" * 129},
        {"source_url": "javascript:alert(1)"},
        {"source_url": "http://localhost/a"},
        {"source_url": "https://user:password@example.com"},
        {"source_type": "url", "source_url": None},
        {"input_mode": "claim", "source_type": "url", "source_url": "https://example.com"},
        {"unknown_field": "unexpected"},
        {"text": "\ud800한국어"},
    ],
)
async def test_invalid_input_is_400_and_does_not_create_a_session(client, changes):
    response = await client.post(
        "/api/analyses",
        content=json.dumps(article(**changes)),
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_INPUT"
    assert "medifact_session" not in response.cookies


@pytest.mark.parametrize("mode,length", [("article", 20_000), ("claim", 500)])
async def test_accepts_exact_length_boundaries(client, mode, length):
    data = await submit(client, input_mode=mode, title=None, text="가" * length)
    assert len(data["input"]["text"]) == length


async def test_normalizes_line_endings_before_counting_and_idempotency(client):
    payload = article(text="가" * 19_998 + "\r\n나")
    first = await client.post("/api/analyses", json=payload)
    assert first.status_code == 202
    payload["text"] = "가" * 19_998 + "\n나"
    second = await client.post("/api/analyses", json=payload)
    assert second.json() == first.json()
    data = (await client.get(f"/api/analyses/{first.json()['analysis_id']}")).json()
    assert data["input"]["text"] == payload["text"]


async def test_duplicate_key_returns_same_id_but_different_content_conflicts(client):
    payload = article()
    first = await client.post("/api/analyses", json=payload)
    again = await client.post("/api/analyses", json=payload)
    assert first.status_code == again.status_code == 202
    assert first.json() == again.json()
    payload["title"] = "다른 기사"
    conflict = await client.post("/api/analyses", json=payload)
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "REQUEST_KEY_CONFLICT"


async def test_parallel_duplicate_requests_create_one_analysis(client):
    await submit(client)  # Establish the server-issued session before concurrent POSTs.
    payload = article()
    results = await asyncio.gather(*[client.post("/api/analyses", json=payload) for _ in range(8)])
    assert {r.status_code for r in results} == {202}
    assert len({r.json()["analysis_id"] for r in results}) == 1


async def test_other_session_cannot_read_or_mutate_analysis(client, app):
    data = await submit(client)
    path = f"/api/analyses/{data['analysis_id']}"
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as other:
        assert (await other.get(path)).status_code == 404
        assert (
            await other.post(
                path + "/verifications", json={"claim_ids": [str(uuid4())], "request_key": "verify"}
            )
        ).status_code == 404
        assert (
            await other.post(
                path + "/retries",
                json={"stage": "style", "target_id": "광고성", "request_key": "retry"},
            )
        ).status_code == 404
        assert (await other.get("/api/analyses/missing")).json()["error"]["code"] == "NOT_FOUND"


async def test_cookie_is_server_issued_and_responses_are_not_cacheable(client):
    client.cookies.set("medifact_session", "attacker-controlled")
    response = await client.post("/api/analyses", json=article())
    cookie = response.headers["set-cookie"]
    assert "attacker-controlled" not in cookie
    assert "HttpOnly" in cookie
    assert "SameSite=strict" in cookie
    assert response.headers["cache-control"] == "no-store"
    data = await client.get(f"/api/analyses/{response.json()['analysis_id']}")
    assert data.headers["cache-control"] == "no-store"


async def test_expired_analysis_is_deleted_and_key_cannot_recreate_it(client, clock):
    payload = article()
    response = await client.post("/api/analyses", json=payload)
    identifier = response.json()["analysis_id"]
    clock[0] += 3599
    assert (await client.post("/api/analyses", json=payload)).json() == response.json()
    clock[0] += 1
    assert (await client.get(f"/api/analyses/{identifier}")).status_code == 404
    assert (await client.post("/api/analyses", json=payload)).status_code == 404
    with sqlite3.connect(os.environ["MEDIFACT_DATABASE_PATH"]) as db:
        assert db.execute("SELECT count(*) FROM analyses").fetchone()[0] == 0


async def test_database_restores_analysis_and_session_after_app_restart(client, clock):
    data = await submit(client)
    restored = create_app(clock=lambda: clock[0])
    async with restored.router.lifespan_context(restored):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=restored),
            base_url="http://test",
            cookies=client.cookies,
        ) as second:
            response = await second.get(f"/api/analyses/{data['analysis_id']}")
            assert response.status_code == 200
            assert response.json() == data


async def test_error_does_not_echo_input_and_contains_request_id(client):
    secret = "PRIVATE_INPUT_123"
    response = await client.post("/api/analyses", json=article(text=secret))
    assert response.status_code == 400
    assert secret not in response.text
    assert response.json()["error"]["request_id"] == response.headers["x-request-id"]


async def test_unavailable_routes_never_simulate_results(client):
    response = await client.post(
        "/api/article-extractions",
        json={"url": "https://example.com/news", "request_key": "extract"},
    )
    assert response.status_code == 503
    data = await submit(client)
    path = f"/api/analyses/{data['analysis_id']}"
    verification = await client.post(
        path + "/verifications", json={"claim_ids": [str(uuid4())], "request_key": "verify"}
    )
    assert verification.status_code == 400
    retry = await client.post(
        path + "/retries", json={"stage": "style", "target_id": "광고성", "request_key": "retry"}
    )
    assert retry.status_code == 409
    assert (await client.get(path)).json() == data


async def test_openapi_documents_analysis_contract_and_actual_errors(client):
    schema = (await client.get("/openapi.json")).json()
    post = schema["paths"]["/api/analyses"]["post"]
    assert "202" in post["responses"]
    assert "400" in post["responses"]
    assert "422" not in post["responses"]


async def test_new_analysis_near_session_expiry_still_gets_one_hour(client, clock):
    await submit(client)
    clock[0] += 86400 - 10
    data = await submit(client)
    clock[0] += 3599
    assert (await client.get(f"/api/analyses/{data['analysis_id']}")).status_code == 200
    clock[0] += 1
    assert (await client.get(f"/api/analyses/{data['analysis_id']}")).status_code == 404


async def test_capacity_limit_preserves_existing_analysis_and_idempotency(client):
    first_payload = article()
    first = await client.post("/api/analyses", json=first_payload)
    for _ in range(19):
        await submit(client)
    limited = await client.post("/api/analyses", json=article())
    assert limited.status_code == 429
    repeated = await client.post("/api/analyses", json=first_payload)
    assert repeated.status_code == 202
    assert repeated.json() == first.json()
    assert (await client.get(f"/api/analyses/{first.json()['analysis_id']}")).status_code == 200


async def test_secure_cookie_setting_and_forged_cookie_cannot_read(client, monkeypatch, clock):
    data = await submit(client)
    monkeypatch.setenv("MEDIFACT_SECURE_COOKIE", "true")
    app = create_app(clock=lambda: clock[0])
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="https://test",
            cookies={"medifact_session": "forged-token"},
        ) as other:
            assert (await other.get(f"/api/analyses/{data['analysis_id']}")).status_code == 404
            response = await other.post("/api/analyses", json=article())
            assert response.status_code == 202
            assert "Secure" in response.headers["set-cookie"]


async def test_malformed_json_is_safe_400(client):
    response = await client.post(
        "/api/analyses", content=b'{"private":', headers={"Content-Type": "application/json"}
    )
    assert response.status_code == 400
    assert "private" not in response.text


@pytest.mark.parametrize("payload", [b"\xff", b'{"text": "\xff"}'])
async def test_invalid_utf8_uses_the_documented_error_envelope(client, payload):
    response = await client.post(
        "/api/analyses", content=payload, headers={"Content-Type": "application/json"}
    )
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_INPUT"
    assert response.json()["error"]["request_id"] == response.headers["x-request-id"]


async def test_unknown_routes_and_methods_have_structured_errors(client):
    missing = await client.get("/api/unknown")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "NOT_FOUND"
    wrong_method = await client.delete("/api/analyses/unknown")
    assert wrong_method.status_code == 405
    assert wrong_method.json()["error"]["code"] == "METHOD_NOT_ALLOWED"
    assert "GET" in wrong_method.headers["allow"]


async def test_failed_admission_does_not_exhaust_sessions_after_analyses_expire(tmp_path, clock):
    settings = Settings(database_path=tmp_path / "capacity.sqlite3", max_analyses=1, max_sessions=2)
    app = create_app(settings=settings, clock=lambda: clock[0])
    async with app.router.lifespan_context(app):
        async with (
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://test"
            ) as first,
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://test"
            ) as second,
        ):
            await submit(first)
            for _ in range(3):
                rejected = await second.post("/api/analyses", json=article())
                assert rejected.status_code == 429
                assert "medifact_session" not in rejected.cookies
            clock[0] += 3601
            accepted = await second.post("/api/analyses", json=article())
            assert accepted.status_code == 202, accepted.text
            with sqlite3.connect(settings.database_path) as db:
                assert db.execute("SELECT count(*) FROM sessions").fetchone()[0] == 2

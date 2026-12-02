import httpx
import pytest

from medifact.main import create_app


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def clock():
    return [1_800_000_000.0]


@pytest.fixture
def app(tmp_path, monkeypatch, clock):
    monkeypatch.setenv("MEDIFACT_DATABASE_PATH", str(tmp_path / "test.sqlite3"))
    monkeypatch.setenv("MEDIFACT_CLAIM_EXTRACTOR", "disabled")
    return create_app(clock=lambda: clock[0])


@pytest.fixture
async def client(app):
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            yield client

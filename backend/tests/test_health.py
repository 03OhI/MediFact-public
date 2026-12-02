import httpx
import pytest

from medifact.config import Settings
from medifact.main import create_app


@pytest.mark.anyio
async def test_health_reports_unconfigured_engines():
    app = create_app(settings=Settings(claim_extractor="disabled"))
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.get("/health")
        assert response.status_code == 200
        assert response.json()["status"] == "ok"
        assert response.json()["capabilities"] == {
            "article_extraction": False,
            "style": False,
            "claim_extraction": False,
            "claim_verification": False,
        }

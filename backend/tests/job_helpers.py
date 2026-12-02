import sys

from medifact.claim_process import run_claims
from medifact.claims import Candidate


async def controlled_extractor(text):
    if text.startswith("지연"):
        return await run_claims(text, command=[sys.executable, "-c", "import time; time.sleep(10)"])
    if text.startswith("오류"):
        raise RuntimeError("private upstream detail MUST NOT APPEAR")
    if text.startswith("불일치"):
        return [Candidate("임의 주장", "다른 원문", (0, 2))]
    return await run_claims(text)

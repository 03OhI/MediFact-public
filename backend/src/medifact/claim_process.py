"""One bounded-input extraction process; no research imports or provider calls."""

import json
import os
import subprocess
import sys
from dataclasses import asdict

import anyio

from .claims import Candidate, extract_claims


async def run_claims(text: str, *, command=None) -> list[Candidate]:
    # command is an internal test seam, never supplied by an API request or environment.
    completed = await anyio.run_process(
        command or [sys.executable, "-m", "medifact.claim_process"],
        input=text.encode("utf-8"),
        stderr=subprocess.DEVNULL,
        creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
    )
    rows = json.loads(completed.stdout)
    return [
        Candidate(row["text"], row["source_sentence"], tuple(row["source_span"])) for row in rows
    ]


if __name__ == "__main__":
    source = sys.stdin.buffer.read(80_001).decode("utf-8")
    if len(source) > 20_000:
        raise ValueError("Input limit exceeded")
    sys.stdout.write(json.dumps([asdict(candidate) for candidate in extract_claims(source)]))

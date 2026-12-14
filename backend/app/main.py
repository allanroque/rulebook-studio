"""API do EDA Rulebook Studio. Escuta apenas onde for mandada (padrão 127.0.0.1)."""

from __future__ import annotations

import asyncio
import os
import shutil
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from runner import engine

app = FastAPI(title="EDA Rulebook Studio", version="0.3.0", docs_url="/api/docs", openapi_url="/api/openapi.json")
_slots = asyncio.Semaphore(int(os.environ.get("STUDIO_MAX_PARALLEL_RUNS", "2")))
_version_cache: Dict[str, str] = {}


class ReplayEvent(BaseModel):
    delay: float = Field(0, ge=0, le=300)
    event: Dict[str, Any]


class TestRunRequest(BaseModel):
    rulebook: str = Field(..., max_length=500_000)
    events: List[ReplayEvent] = Field(..., min_length=1, max_length=engine.MAX_EVENTS)
    vars: Optional[Dict[str, Any]] = None
    drain: float = Field(2, ge=0, le=120)


def _version() -> str:
    key = engine.runner_mode()
    if key not in _version_cache or _version_cache[key] == "indisponível":
        _version_cache[key] = engine.engine_version()
    return _version_cache[key]


@app.get("/api/health")
async def health() -> Dict[str, Any]:
    mode = engine.runner_mode()
    available = bool(shutil.which("ansible-rulebook" if mode == "local" else "podman"))
    version = await asyncio.to_thread(_version) if available else "indisponível"
    return {"status": "ok", "runner": mode, "engine_available": available and version != "indisponível", "engine_version": version}


@app.get("/api/engine-profiles")
async def engine_profiles() -> List[Dict[str, Any]]:
    return engine.load_profiles()


@app.post("/api/test-runs")
async def test_runs(body: TestRunRequest) -> Dict[str, Any]:
    """Executa o rulebook no motor real em modo match-only (ações externas removidas)."""
    async with _slots:
        try:
            result = await asyncio.to_thread(
                engine.run_test, body.rulebook, [e.model_dump() for e in body.events], body.vars, body.drain
            )
        except engine.TestInputError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except OSError as exc:
            raise HTTPException(status_code=503, detail=f"Motor indisponível: {exc}") from exc
    result["engine_version"] = await asyncio.to_thread(_version)
    return result


_dist = Path(os.environ.get("STUDIO_STATIC_DIR", Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"))
if _dist.is_dir():
    app.mount("/", StaticFiles(directory=_dist, html=True), name="static")

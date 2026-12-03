"""HTTP wrapper for the frozen detector. Private service: only the GCA backend calls it.

  POST /v1/assess   Bearer ML_SERVICE_TOKEN   one person's 1-minute band rows -> assessment
  GET  /healthz     weights loaded and reproduce-check passed

The detector is shadow-mode only: it returns findings, it never contacts anyone.
"""
from __future__ import annotations

import hmac
import json
import os
import threading
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from fastapi import Depends, FastAPI, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field

import inference

MAX_ROWS = 120_000  # ~83 days of 1-minute rows
REFERENCE = Path(__file__).with_name("reference.json")
_lock = threading.Lock()  # one assessment at a time keeps memory bounded on a small instance
_state = {"ready": False, "detail": "starting"}
bearer = HTTPBearer(auto_error=False)


def reference_input():
    rng = np.random.default_rng(7)
    from dl import L_CAL, L_RECENT, N_CAL, N_RECENT  # noqa: WPS433 (path set by inference)
    return (torch.from_numpy(rng.normal(size=(2, L_CAL, N_CAL)).astype(np.float32)),
            torch.from_numpy(rng.normal(size=(2, L_RECENT, N_RECENT)).astype(np.float32)))


def reference_logits() -> list[list[float]]:
    cal, rec = reference_input()
    with torch.no_grad():
        return inference.load_model()(cal, rec).tolist()


def check_reproduces() -> None:
    """Reload-and-reproduce check (PIPELINE.md step 15): the saved weights must give the logits recorded at release."""
    got, want = np.array(reference_logits()), np.array(json.loads(REFERENCE.read_text())["logits"])
    if not np.allclose(got, want, atol=1e-4):
        raise RuntimeError(f"weights do not reproduce the recorded outputs (max diff {np.abs(got - want).max():.2e})")


def lifespan_check():
    try:
        check_reproduces()
        _state.update(ready=True, detail="ok")
    except Exception as e:  # noqa: BLE001 - surface any failure on /healthz and refuse to serve
        _state.update(ready=False, detail=str(e)[:200])


@asynccontextmanager
async def lifespan(_app):
    lifespan_check()
    yield


app = FastAPI(title="GCA detector", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)


def require_token(creds: HTTPAuthorizationCredentials | None = Depends(bearer)):
    token = os.environ.get("ML_SERVICE_TOKEN", "")
    if len(token) < 16:
        raise HTTPException(503, "service token not configured")
    if creds is None or not hmac.compare_digest(creds.credentials.encode(), token.encode()):
        raise HTTPException(401, "unauthorized")


class AssessRequest(BaseModel):
    spo2Scale: int = Field(1, ge=1, le=2)
    utcOffsetMinutes: int = Field(0, ge=-840, le=840)
    ts: list[int]            # minute start, epoch seconds (UTC)
    receivedAt: list[int]    # epoch seconds (UTC)
    hr: list[float | None]
    spo2: list[float | None]
    accel: list[float | None]
    quality: list[float | None]
    offWrist: list[bool]


@app.get("/healthz")
def healthz():
    if not _state["ready"]:
        raise HTTPException(503, _state["detail"])
    return {"ok": True, "model": inference.MODEL_VERSION}


@app.post("/v1/assess", dependencies=[Depends(require_token)])
def assess(req: AssessRequest):
    if not _state["ready"]:
        raise HTTPException(503, _state["detail"])
    n = len(req.ts)
    if n > MAX_ROWS:
        raise HTTPException(413, f"at most {MAX_ROWS} rows")
    if not all(len(c) == n for c in (req.receivedAt, req.hr, req.spo2, req.accel, req.quality, req.offWrist)):
        raise HTTPException(422, "all columns must have the same length")
    dev = pd.DataFrame({
        "ts": pd.to_datetime(req.ts, unit="s"), "received_at": pd.to_datetime(req.receivedAt, unit="s"),
        "hr": pd.array(req.hr, dtype="Float32").to_numpy(dtype="float32", na_value=np.nan),
        "spo2": pd.array(req.spo2, dtype="Float32").to_numpy(dtype="float32", na_value=np.nan),
        "accel_mag": pd.array(req.accel, dtype="Float32").to_numpy(dtype="float32", na_value=np.nan),
        "quality": pd.array(req.quality, dtype="Float32").to_numpy(dtype="float32", na_value=np.nan),
        "off_wrist_flag": req.offWrist,
    }).sort_values("ts").reset_index(drop=True)
    with _lock:
        return inference.assess(dev, req.spo2Scale, req.utcOffsetMinutes)

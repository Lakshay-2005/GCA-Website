"""HTTP wrapper for the frozen detector. Private service: only the GCA backend calls it.

  POST /v1/assess   Bearer ML_SERVICE_TOKEN   one person's 1-minute band rows -> assessment
  GET  /health      weights loaded and reproduce-check passed (alias: /healthz)
  GET  /version     model version, weights hash, frozen thresholds and policy flags (no secrets)

Logs are one JSON object per line (no readings, no tokens).

The detector is shadow-mode only: it returns findings, it never contacts anyone.
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import logging
import os
import sys
import threading
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field

import inference

MAX_ROWS = 120_000  # ~83 days of 1-minute rows
ASSESS_TIMEOUT_S = float(os.environ.get("ML_ASSESS_TIMEOUT_S", "75"))  # backend waits 90 s by default
REFERENCE = Path(__file__).with_name("reference.json")
_lock = threading.Lock()  # one assessment at a time keeps memory bounded on a small instance
_state = {"ready": False, "detail": "starting", "started": time.time()}
bearer = HTTPBearer(auto_error=False)


class JsonFormatter(logging.Formatter):
    def format(self, record):  # noqa: A003
        out = {"t": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(record.created)), "level": record.levelname.lower(),
               "msg": record.getMessage()}
        out.update(getattr(record, "fields", {}))
        if record.exc_info:
            out["error"] = self.formatException(record.exc_info)[-500:]
        return json.dumps(out)


log = logging.getLogger("detector")
if not log.handlers:
    _h = logging.StreamHandler(sys.stdout)
    _h.setFormatter(JsonFormatter())
    log.addHandler(_h)
    log.setLevel(logging.INFO)
    log.propagate = False


def info(msg: str, **fields):
    log.info(msg, extra={"fields": fields})


def weights_sha256() -> str:
    return hashlib.sha256((inference.ROOT / "models" / "gru.pt").read_bytes()).hexdigest()[:16]


def reference_input():
    rng = np.random.default_rng(7)
    from dl import L_CAL, L_RECENT, N_CAL, N_RECENT  # noqa: WPS433 (path set by inference)
    return (torch.from_numpy(rng.normal(size=(2, L_CAL, N_CAL)).astype(np.float32)),
            torch.from_numpy(rng.normal(size=(2, L_RECENT, N_RECENT)).astype(np.float32)))


def reference_logits() -> list[list[float]]:
    cal, rec = reference_input()
    with torch.no_grad():
        return inference.load_model()(cal, rec).tolist()


CALIBRATION = Path(__file__).resolve().parent.parent / "models" / "gru_calibration.json"


def apply_calibration(cal: dict, p) -> np.ndarray:
    """Platt / isotonic map saved with the model (tools/recalibrate_gru.py). Monotonic, so alert decisions at
    the frozen thresholds are unchanged. Used for monitoring only; calibrated values are never returned."""
    p = np.clip(np.asarray(p, float), 1e-6, 1 - 1e-6)
    if cal["method"] == "platt":
        return 1 / (1 + np.exp(-(cal["a"] * np.log(p / (1 - p)) + cal["b"])))
    return np.interp(p, cal["x"], cal["y"])


def check_calibration() -> dict:
    """Reload check: the saved calibration must hash to its recorded sha256 and reproduce its probe outputs."""
    doc = json.loads(CALIBRATION.read_text())
    if hashlib.sha256(json.dumps(doc["channels"], sort_keys=True).encode()).hexdigest() != doc["sha256"]:
        raise RuntimeError("calibration file does not match its recorded hash")
    for ch, cal in doc["channels"].items():
        if not np.allclose(apply_calibration(cal, cal["probe"]), cal["expected"], atol=1e-6):
            raise RuntimeError(f"calibration for {ch} does not reproduce its probe outputs")
    return {ch: cal["method"] for ch, cal in doc["channels"].items()} | {"sha256": doc["sha256"][:16]}


def check_reproduces() -> None:
    """Reload-and-reproduce check (PIPELINE.md step 15): the saved weights must give the logits recorded at release,
    and the saved calibration must reproduce its probe outputs."""
    got, want = np.array(reference_logits()), np.array(json.loads(REFERENCE.read_text())["logits"])
    if not np.allclose(got, want, atol=1e-4):
        raise RuntimeError(f"weights do not reproduce the recorded outputs (max diff {np.abs(got - want).max():.2e})")
    _state["calibration"] = check_calibration()


def lifespan_check():
    try:
        check_reproduces()
        _state.update(ready=True, detail="ok")
        info("startup", ready=True, model=inference.MODEL_VERSION, weights=weights_sha256())
    except Exception as e:  # noqa: BLE001 - surface any failure on /health and refuse to serve
        _state.update(ready=False, detail=str(e)[:200])
        log.error("startup check failed", extra={"fields": {"detail": str(e)[:200]}})


@asynccontextmanager
async def lifespan(_app):
    lifespan_check()
    yield


app = FastAPI(title="GCA detector", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)


@app.middleware("http")
async def access_log(request: Request, call_next):
    rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
    t0 = time.perf_counter()
    status = 500
    try:
        response = await call_next(request)
        status = response.status_code
        response.headers["x-request-id"] = rid
        return response
    finally:
        if request.url.path not in ("/health", "/healthz") or status != 200:
            info("request", rid=rid, method=request.method, path=request.url.path, status=status,
                 ms=round((time.perf_counter() - t0) * 1000))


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


# Input contract (PIPELINE.md step 15). Refused (422): ts not on whole minutes, or receivedAt < ts. Repaired and
# counted in inputNulled: rows out of order are sorted, a repeated minute keeps its last row ("duplicates"), and
# values outside these physical ranges become missing, so one bad sample never blocks a person's assessment.
RANGES = {"hr": (25, 230), "spo2": (50, 100), "accel_mag": (0, 16), "quality": (0, 100)}


def check_contract(req: "AssessRequest") -> tuple[pd.DataFrame, dict]:
    ts = np.asarray(req.ts, dtype=np.int64)
    if len(ts) and np.any(ts % 60):
        raise HTTPException(422, "ts must be whole minutes (epoch seconds)")
    recv = np.asarray(req.receivedAt, dtype=np.int64)
    if np.any(recv < ts):
        raise HTTPException(422, "receivedAt must be >= ts")
    cols = {"hr": req.hr, "spo2": req.spo2, "accel_mag": req.accel, "quality": req.quality}
    dev = pd.DataFrame({"ts": pd.to_datetime(ts, unit="s"), "received_at": pd.to_datetime(recv, unit="s"),
                        **{k: pd.array(v, dtype="Float32").to_numpy(dtype="float32", na_value=np.nan) for k, v in cols.items()},
                        "off_wrist_flag": req.offWrist})
    nulled = {}
    dev = dev.sort_values("ts", kind="stable")
    dup = dev.ts.duplicated(keep="last")
    if dup.any():
        nulled["duplicates"] = int(dup.sum())
        dev = dev[~dup]
    dev = dev.reset_index(drop=True)
    for k, (lo, hi) in RANGES.items():
        bad = dev[k].notna() & ((dev[k] < lo) | (dev[k] > hi))
        if bad.any():
            nulled[k] = int(bad.sum())
            dev.loc[bad, k] = np.nan
    return dev, nulled


@app.get("/health")
@app.get("/healthz")
def health():
    if not _state["ready"]:
        raise HTTPException(503, _state["detail"])
    return {"ok": True, "model": inference.MODEL_VERSION, "uptimeS": int(time.time() - _state["started"])}


@app.get("/version")
def version():
    """Public facts about the frozen model. No scores, no data, no secrets."""
    return {
        "model": inference.MODEL_VERSION,
        "weightsSha256": weights_sha256(),
        "calibration": _state.get("calibration"),
        "commit": os.environ.get("RENDER_GIT_COMMIT", "")[:12] or None,
        "thresholds": inference.FROZEN["thr"],
        "safety": inference.FROZEN["safety"],
        "policy": {"shadowMode": True, "feedbackLearning": False, "spo2Scale": "1 unless a clinician sets 2",
                   "rawScoresReturned": False, "thresholdsStatus": "placeholder until clinician sign-off"},
        "runtime": {"python": sys.version.split()[0], "torch": torch.__version__},
    }


class Busy(Exception):
    pass


def _run_locked(dev: pd.DataFrame, scale: int, offset: int) -> dict:
    if not _lock.acquire(timeout=5):
        raise Busy()
    try:
        return inference.assess(dev, scale, offset)
    finally:
        _lock.release()


@app.post("/v1/assess", dependencies=[Depends(require_token)])
async def assess(req: AssessRequest):
    if not _state["ready"]:
        raise HTTPException(503, _state["detail"])
    n = len(req.ts)
    if n > MAX_ROWS:
        raise HTTPException(413, f"at most {MAX_ROWS} rows")
    if not all(len(c) == n for c in (req.receivedAt, req.hr, req.spo2, req.accel, req.quality, req.offWrist)):
        raise HTTPException(422, "all columns must have the same length")
    dev, nulled = check_contract(req)
    t0 = time.perf_counter()
    try:
        out = await asyncio.wait_for(asyncio.to_thread(_run_locked, dev, req.spo2Scale, req.utcOffsetMinutes), ASSESS_TIMEOUT_S)
    except Busy:
        raise HTTPException(503, "busy: another assessment is running") from None
    except asyncio.TimeoutError:
        log.warning("assess timeout", extra={"fields": {"rows": n, "timeoutS": ASSESS_TIMEOUT_S}})
        raise HTTPException(504, "assessment timed out") from None
    if nulled:
        out["inputNulled"] = nulled
    info("assess", rows=n, nulled=sum(nulled.values()), state=out.get("state"), days=out.get("daysOfData"),
         flags=len((out.get("personal") or {}).get("flags", [])), safety=len(out.get("safety", [])),
         ms=round((time.perf_counter() - t0) * 1000))
    return out

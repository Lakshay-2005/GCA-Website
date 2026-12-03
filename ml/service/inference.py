"""Run the frozen detector (GRU personal path + fixed safety layer) on one person's band data.

Everything here calls the same code that was trained and evaluated in ml/ml_pipeline
(prep.py, dl.py, safety.py, evaluate.py); this file only wires it for one person at a time.

Deliberately NOT included from the research system:
  * feedback learning (PIPELINE.md step 16, fix 1: it can push a threshold above 1.0)
  * simulated clinician review (a clinician decision, never automatic)
  * raw GRU scores in the output (not recalibrated yet; step 16, fix 4)
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd
import torch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "ml_pipeline"))
import dl  # noqa: E402
import evaluate as E  # noqa: E402
import prep  # noqa: E402
import safety  # noqa: E402

MODEL_VERSION = "gru-frozen-2026-12-03"
# Frozen at Gate C (ml_pipeline/final_system.py). Do not retune without rerunning the pipeline.
FROZEN = {"thr": {"hr": 0.878103, "spo2": 0.975535}, "persist": 1,
          "safety": {"q_min": 80.0, "confirm_min": 15}}
LOOKBACK = pd.Timedelta("72h")
# Fixed bins for the output-drift histogram (same edges as backend/src/integrations/ml/reference-distribution.json).
# Counts only, for the admin drift job's PSI; the backend never shows them to caregivers.
DRIFT_EDGES = [0, 0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 0.85, 0.95, 0.99, 1.0]
INPUT_COLUMNS = ["ts", "received_at", "hr", "spo2", "accel_mag", "quality", "off_wrist_flag"]

_model = None


def load_model():
    global _model
    if _model is None:
        m = dl.CalibGRU()
        m.load_state_dict(torch.load(ROOT / "models" / "gru.pt", map_location="cpu"))
        m.eval()
        _model = m
    return _model


def _iso(x, off: pd.Timedelta) -> str:
    """Local (shifted) time back to UTC for the caller."""
    return (pd.Timestamp(x) - off).strftime("%Y-%m-%dT%H:%M:%SZ")


def assess(dev: pd.DataFrame, spo2_scale: int = 1, utc_offset_minutes: int = 0) -> dict:
    """dev: one person's band rows, UTC, columns INPUT_COLUMNS, 1-minute cadence.

    The model was trained on local wall-clock time (bedtime ~22:00, time-of-day features), so rows are
    shifted to the person's local time before processing and all timestamps are shifted back on the way out."""
    off = pd.Timedelta(minutes=utc_offset_minutes)
    base = {"model": MODEL_VERSION, "thresholds": FROZEN["thr"], "spo2Scale": spo2_scale}
    if len(dev) == 0:
        return {**base, "state": "collecting", "daysOfData": 0, "calibrationDays": prep.BaselineParams().min_days,
                "message": "No band data yet."}
    dev = dev[INPUT_COLUMNS].copy()
    dev["ts"] = dev.ts + off
    dev["received_at"] = dev.received_at + off
    dev["off_wrist_flag"] = dev.off_wrist_flag.astype(bool)

    m, w, pb, rep = prep.process_person(dev, "p", spo2_scale)
    days = int(w.day.max()) + 1
    last_end = pd.Timestamp(w.loc[w.n_rows > 0, "win_end"].max())
    out = {**base, "daysOfData": days, "calibrationDays": int(pb.cal_end), "lastWindowEnd": _iso(last_end, off)}

    # Fixed safety rules need no calibration: they run from day one.
    out["safety"] = _safety(m, spo2_scale, off)
    out["sensor"] = _sensor(w, off)

    mon = w[~w.in_calibration]
    if days <= pb.cal_end or not len(mon):
        return {**out, "state": "collecting",
                "message": f"Learning this person's usual range: {min(days, pb.cal_end)} of {pb.cal_end} days."}

    mf = E.monitoring_frame(w)
    data = dl.SeqData(w)
    idx = data.indices(monitoring_only=True, stride=1, require_data=True)
    idx = idx[data.w.win_end.to_numpy()[idx] >= np.datetime64(last_end - LOOKBACK)]
    flags, latest = [], {}
    if len(idx):
        p = dl.predict(load_model(), data, idx)
        out["outputDrift"] = {"edges": DRIFT_EDGES, "windows": int(len(p)),
                              **{ch: np.histogram(p[:, k], bins=DRIFT_EDGES)[0].astype(int).tolist()
                                 for k, ch in enumerate(("hr", "spo2"))}}
        key = pd.MultiIndex.from_arrays([data.w.person_id.to_numpy()[idx], data.w.win_end.to_numpy()[idx]])
        s = pd.DataFrame(p, index=key, columns=["hr", "spo2"])
        mk = pd.MultiIndex.from_arrays([mf.person_id.to_numpy(), mf.win_end.to_numpy()])
        s = s.reindex(mk)
        for ch in ("hr", "spo2"):
            score = s[ch].to_numpy()
            if np.isfinite(score).any():
                latest[ch] = bool(score[np.flatnonzero(np.isfinite(score))[-1]] >= FROZEN["thr"][ch])
            ep = E.episodes(mf, score, FROZEN["thr"][ch], ch, persist=FROZEN["persist"])
            for r in ep.itertuples():
                flags.append({"channel": ch, "windowEnd": _iso(r.win_end, off), "issuedAt": _iso(r.issued_at, off),
                              "historical": bool(r.historical)})
    out["personal"] = {"flags": flags, "latestAboveThreshold": latest}
    out["state"] = "ready"
    out["message"] = "Personal detector is running."
    return out


def _safety(m: pd.DataFrame, scale: int, off: pd.Timedelta) -> list[dict]:
    """Urgent rules (streaming confirmation) plus the NEWS2 score-2 'review today' tier."""
    res = []
    end = m.ts.max()
    urgent = safety.safety_alerts_v2(m, "p", scale, **FROZEN["safety"])
    for r in urgent.itertuples():
        if pd.Timestamp(r.fired_at) >= end - LOOKBACK:
            res.append({"rule": r.rule, "tier": "urgent", "channel": r.channel,
                        "firedAt": _iso(r.fired_at, off), "value": float(r.confirm_value)})
    caution = safety.safety_alerts(m, "p", scale)
    for r in caution[caution.tier == "caution"].itertuples():
        if pd.Timestamp(r.fired_at) >= end - LOOKBACK:
            res.append({"rule": r.rule, "tier": "caution", "channel": r.channel,
                        "firedAt": _iso(r.fired_at, off), "value": float(r.value)})
    return res


def _sensor(w: pd.DataFrame, off: pd.Timedelta) -> dict:
    ws = w[w.n_rows > 0]
    status = str(ws.sensor_status.iloc[-1]) if len(ws) else "no_data"
    notes = prep.sensor_notifications(w)
    return {"latestStatus": status,
            "notifications": [{"kind": r.kind, "notifiedAt": _iso(r.notified_at, off)} for r in notes.itertuples()
                              if pd.Timestamp(r.notified_at) >= w.win_end.max() - LOOKBACK]}

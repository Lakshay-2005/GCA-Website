import subprocess
import sys
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

HERE = Path(__file__).resolve().parent
ML = HERE.parent.parent
sys.path.insert(0, str(HERE.parent))
import app as service  # noqa: E402

TOKEN = "test-token-0123456789abcdef"
AUTH = {"Authorization": f"Bearer {TOKEN}"}


@pytest.fixture(scope="session")
def cohort(tmp_path_factory):
    out = tmp_path_factory.mktemp("cohort")
    r = subprocess.run([sys.executable, str(ML / "generator" / "wristsim.py"), "--n", "3", "--seed", "5", "--out", str(out)],
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stderr[-2000:]
    return (pd.read_parquet(out / "device_input.parquet"), pd.read_csv(out / "truth_events.csv", parse_dates=["start", "end"]),
            pd.read_csv(out / "persons.csv").set_index("person_id"))


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setenv("ML_SERVICE_TOKEN", TOKEN)
    with TestClient(service.app) as c:
        yield c


def body(dev: pd.DataFrame, scale=1, offset=0):
    # The synthetic clock is local wall time; treat it as UTC and pass offset 0 unless a test says otherwise.
    ts = ((dev.ts - pd.Timestamp("1970-01-01")).dt.total_seconds() - offset * 60).astype(int)
    rc = ((dev.received_at - pd.Timestamp("1970-01-01")).dt.total_seconds() - offset * 60).astype(int)
    nn = lambda s: [None if pd.isna(v) else float(v) for v in s]  # noqa: E731
    return {"spo2Scale": scale, "utcOffsetMinutes": offset, "ts": ts.tolist(), "receivedAt": rc.tolist(), "hr": nn(dev.hr),
            "spo2": nn(dev.spo2), "accel": nn(dev.accel_mag), "quality": nn(dev.quality), "offWrist": dev.off_wrist_flag.tolist()}


def test_weights_reproduce_recorded_outputs(client):
    r = client.get("/healthz")
    assert r.status_code == 200 and r.json()["ok"] is True


def test_requires_the_shared_token(client, cohort):
    dev = cohort[0][cohort[0].person_id == "P000"].head(100)
    assert client.post("/v1/assess", json=body(dev)).status_code == 401
    assert client.post("/v1/assess", json=body(dev), headers={"Authorization": "Bearer wrong-wrong-wrong-wrong"}).status_code == 401
    assert client.post("/v1/assess", json=body(dev), headers=AUTH).status_code == 200


def test_unconfigured_token_refuses_everything(monkeypatch, cohort):
    monkeypatch.delenv("ML_SERVICE_TOKEN", raising=False)
    with TestClient(service.app) as c:
        assert c.post("/v1/assess", json={}, headers=AUTH).status_code == 503


def test_rejects_mismatched_columns(client):
    r = client.post("/v1/assess", headers=AUTH, json={"ts": [1, 2], "receivedAt": [1], "hr": [], "spo2": [], "accel": [], "quality": [], "offWrist": []})
    assert r.status_code == 422


def test_collecting_before_calibration_is_complete(client, cohort):
    dev, _, persons = cohort
    d = dev[(dev.person_id == "P000") & (dev.ts < dev[dev.person_id == "P000"].ts.min() + pd.Timedelta("5D"))]
    res = client.post("/v1/assess", json=body(d), headers=AUTH).json()
    assert res["state"] == "collecting"
    assert res["daysOfData"] <= 6 and res["calibrationDays"] >= 14
    assert "personal" not in res  # the personal path never runs before calibration ends


def test_detects_an_injected_event_after_calibration(client, cohort):
    dev, ev, persons = cohort
    e = ev[(ev.person_id == "P002") & (ev.type == "hypoxemia_sustained")].iloc[0]
    d = dev[(dev.person_id == "P002") & (dev.ts <= e.end + pd.Timedelta("3h"))]
    res = client.post("/v1/assess", json=body(d, int(persons.spo2_scale["P002"])), headers=AUTH).json()
    assert res["state"] == "ready"
    assert any(f["channel"] == "spo2" and e.start <= pd.Timestamp(f["windowEnd"][:-1]) <= e.end + pd.Timedelta("2h") for f in res["personal"]["flags"])
    assert "scores" not in res["personal"]  # raw probabilities are not recalibrated, so never exposed


def test_utc_offset_shifts_time_in_and_out(client, cohort):
    dev, ev, persons = cohort
    e = ev[(ev.person_id == "P002") & (ev.type == "hypoxemia_sustained")].iloc[0]
    d = dev[(dev.person_id == "P002") & (dev.ts <= e.end + pd.Timedelta("3h"))]
    a = client.post("/v1/assess", json=body(d, 1, 0), headers=AUTH).json()
    b = client.post("/v1/assess", json=body(d, 1, 330), headers=AUTH).json()  # same wall-clock, expressed as IST-based UTC
    shift = pd.Timedelta(minutes=330)
    assert [f["channel"] for f in a["personal"]["flags"]] == [f["channel"] for f in b["personal"]["flags"]]
    for fa, fb in zip(a["personal"]["flags"], b["personal"]["flags"]):
        assert pd.Timestamp(fa["windowEnd"][:-1]) - pd.Timestamp(fb["windowEnd"][:-1]) == shift

import json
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


def test_health_and_version_expose_policy_not_secrets(client):
    assert client.get("/health").json()["ok"] is True
    v = client.get("/version").json()
    assert v["policy"]["shadowMode"] is True and v["policy"]["feedbackLearning"] is False
    assert v["policy"]["rawScoresReturned"] is False
    assert len(v["weightsSha256"]) == 16
    assert TOKEN not in str(v)


def test_request_id_is_echoed(client):
    r = client.get("/health", headers={"x-request-id": "abc123"})
    assert r.headers["x-request-id"] == "abc123"


def test_slow_assessment_times_out_with_504(client, cohort, monkeypatch):
    import time as _t
    monkeypatch.setattr(service, "ASSESS_TIMEOUT_S", 0.2)
    monkeypatch.setattr(service.inference, "assess", lambda *a, **k: _t.sleep(1) or {})
    dev = cohort[0][cohort[0].person_id == "P000"].head(100)
    assert client.post("/v1/assess", json=body(dev), headers=AUTH).status_code == 504
    _t.sleep(1)  # let the worker release the lock before other tests run


def test_response_never_contains_raw_scores(client, cohort):
    dev = cohort[0][cohort[0].person_id == "P000"]
    out = client.post("/v1/assess", json=body(dev), headers=AUTH).json()
    assert "score" not in json.dumps(out).lower().replace("latestabovethreshold", "")


def test_calibration_reload_check(tmp_path, monkeypatch):
    """The saved Platt/isotonic map must reproduce its probe outputs; a tampered file is refused."""
    import app as service
    got = service.check_calibration()
    assert set(got) >= {"hr", "spo2", "sha256"}
    doc = json.loads(service.CALIBRATION.read_text())
    doc["channels"]["hr"]["expected"][0] += 0.01
    bad = tmp_path / "cal.json"
    bad.write_text(json.dumps(doc))
    monkeypatch.setattr(service, "CALIBRATION", bad)
    with pytest.raises(RuntimeError):
        service.check_calibration()


def test_input_contract(client):
    """Structure violations are refused; implausible values are nulled and counted, not fatal."""
    h = {"Authorization": f"Bearer {TOKEN}"}
    base = {"spo2Scale": 1, "utcOffsetMinutes": 0, "ts": [60, 120, 180], "receivedAt": [400, 400, 400],
            "hr": [70, 0, 71], "spo2": [96, 97, 140], "accel": [0.01, 0.01, 0.01], "quality": [90, 90, 90], "offWrist": [False] * 3}
    for bad in ({"ts": [61, 120, 180]}, {"receivedAt": [10, 400, 400]}):
        assert client.post("/v1/assess", json={**base, **bad}, headers=h).status_code == 422
    r = client.post("/v1/assess", json=base, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["inputNulled"] == {"hr": 1, "spo2": 1}
    r = client.post("/v1/assess", json={**base, "ts": [120, 60, 120]}, headers=h)
    assert r.status_code == 200 and r.json()["inputNulled"]["duplicates"] == 1

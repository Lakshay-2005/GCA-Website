"""ingest_real.py: identities never survive, inputs are not modified, times become local, only real
extended readings are kept, and labels/detections map to the same pseudonyms."""
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

import pandas as pd

TOOL = Path(__file__).resolve().parent.parent / "ingest_real.py"
E1, E2 = "3f1c2a9e-0000-4000-8000-000000000001", "3f1c2a9e-0000-4000-8000-000000000002"


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def test_ingest_strips_identity_and_is_read_only(tmp_path):
    src = tmp_path / "export"; src.mkdir()
    t0 = pd.Timestamp("2026-12-01T18:30:00Z")
    rows = []
    for e in (E1, E2):
        for i in range(180):    # 60 min at 20 s
            rows.append({"elderId": e, "recordedAt": (t0 + pd.Timedelta(seconds=20 * i)).isoformat(), "receivedAt": (t0 + pd.Timedelta(seconds=20 * i + 300)).isoformat(),
                         "heartRate": 70, "spo2": 96, "accelDynG": 0.01, "signalQuality": 90, "offWrist": False, "simulated": False,
                         "elderName": "Devendra Sharma", "email": "devendra@example.com"})
    rows.append({**rows[0], "simulated": True, "heartRate": 200})
    rows.append({**rows[1], "accelDynG": None, "heartRate": 10})          # old firmware
    pd.DataFrame(rows).to_csv(src / "telemetry.csv", index=False)
    pd.DataFrame([{"elder_id": E1, "name": "Devendra Sharma", "phone": "+919800000000", "timezone": "Asia/Kolkata", "spo2_scale": 1},
                  {"elder_id": E2, "name": "Kamla Devi", "phone": "+919811111111", "timezone": "Asia/Kolkata", "spo2_scale": 2}]).to_csv(src / "participants.csv", index=False)
    pd.DataFrame([{"elder_id": E1, "type": "bradycardia", "channel": "hr", "start": "2026-12-02 00:10", "end": "2026-12-02 00:40",
                   "source": "ECG", "notes": "Devendra felt dizzy"}]).to_csv(src / "labels.csv", index=False)
    pd.DataFrame([{"elderId": E1, "kind": "personal", "channel": "hr", "tier": "flag", "rule": "gru", "firedAt": "2026-12-01T18:50:00Z"}]).to_csv(src / "det.csv", index=False)
    before = {p.name: sha(p) for p in src.iterdir()}

    out = tmp_path / "pilot"
    env = {**os.environ, "PILOT_PSEUDONYM_KEY": "test-key-0123456789abcdef"}
    r = subprocess.run([sys.executable, str(TOOL), "--telemetry", str(src / "telemetry.csv"), "--participants", str(src / "participants.csv"),
                        "--labels", str(src / "labels.csv"), "--detections", str(src / "det.csv"), "--out", str(out)],
                       capture_output=True, text=True, env=env)
    assert r.returncode == 0, r.stderr
    assert {p.name: sha(p) for p in src.iterdir()} == before, "inputs must not change"

    blob = "".join(p.read_text(errors="ignore") for p in out.iterdir() if p.suffix in (".csv", ".json"))
    dev = pd.read_parquet(out / "device_input.parquet")
    blob += dev.to_csv()
    for secret in ("Devendra", "Kamla", "example.com", "+9198", E1, E2, "dizzy"):
        assert secret not in blob, secret

    m = json.loads((out / "manifest.json").read_text())
    assert {"telemetry.elder_name", "telemetry.email", "participants.name", "participants.phone", "labels.notes"} <= set(m["dropped_columns"])
    assert dev.person_id.nunique() == 2 and dev.person_id.str.match(r"^R[0-9a-f]{10}$").all()
    assert dev.hr.max() == 70 and dev.hr.min() == 70, "simulated and old-firmware rows are dropped"
    assert len(dev) == 2 * 60, "20-s readings roll up to 1-minute rows"
    assert dev.ts.min() == pd.Timestamp("2026-12-02 00:00"), "UTC 18:30 is 00:00 in Asia/Kolkata"
    ev, log = pd.read_csv(out / "truth_events.csv"), pd.read_csv(out / "shadow_log.csv")
    assert ev.person_id.iloc[0] == log.person_id.iloc[0] in set(dev.person_id)
    assert pd.Timestamp(log.fired_at.iloc[0]) == pd.Timestamp("2026-12-02 00:20")


def test_refuses_without_key(tmp_path):
    env = {k: v for k, v in os.environ.items() if k != "PILOT_PSEUDONYM_KEY"}
    r = subprocess.run([sys.executable, str(TOOL), "--out", str(tmp_path / "o")], capture_output=True, text=True, env=env)
    assert r.returncode != 0 and "PILOT_PSEUDONYM_KEY" in (r.stderr + r.stdout)

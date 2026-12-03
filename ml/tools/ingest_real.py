"""Turn a pilot export into the pipeline's device schema, with identities stripped. Read-only.

It reads files only (never a database; the export is made by an admin with the read-only query in
docs/PILOT_PROTOCOL.md) and never writes next to its inputs. Every person id is replaced by a keyed
pseudonym, R + 10 hex chars = HMAC-SHA256(key, elder id). The key comes from the PILOT_PSEUDONYM_KEY
environment variable, is never written anywhere, and is needed again only to add later exports to the
same people. Columns that could identify someone (names, contacts, addresses, birth dates, free text)
are dropped before anything else happens, and their names are listed in the manifest.

Inputs (CSV or parquet), any of:
  --telemetry   elder_id, recorded_at (UTC), received_at (UTC), heart_rate, spo2, accel_dyn_g,
                signal_quality, off_wrist, simulated          (telemetry_readings export)
  --participants  pilot_participants.csv template (elder_id, timezone, spo2_scale, ...)
  --labels      pilot_events.csv template          -> truth_events.csv
  --detections  ml_detections export (elder_id, kind, channel, tier, rule, fired_at) -> shadow_log.csv
Output folder (--out): device_input.parquet, persons.csv, truth_events.csv, shadow_log.csv, manifest.json

  PILOT_PSEUDONYM_KEY=... python tools/ingest_real.py --telemetry export.csv --participants p.csv --out data/pilot
"""
from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import os
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd

PII = re.compile(r"(name|email|e_mail|phone|mobile|address|street|postcode|pin_?code|dob|birth|aadhaar|passport|"
                 r"note|comment|free_?text|ip_?addr|device_?serial|lat|lon)", re.I)
KEEP_NOTES = False  # free-text notes are never carried into the dataset


def read(path: str) -> pd.DataFrame:
    p = Path(path)
    df = pd.read_parquet(p) if p.suffix == ".parquet" else pd.read_csv(p)
    df.columns = [re.sub(r"(?<!^)(?=[A-Z])", "_", c).lower() for c in df.columns]   # camelCase -> snake_case
    return df


def strip_pii(df: pd.DataFrame, allowed: set[str], dropped: list[str], src: str) -> pd.DataFrame:
    bad = [c for c in df.columns if c not in allowed and (PII.search(c) or df[c].dtype == object and c not in allowed)]
    dropped += [f"{src}.{c}" for c in bad]
    return df.drop(columns=bad)


class Pseudonymiser:
    def __init__(self, key: str):
        if len(key) < 16:
            raise SystemExit("PILOT_PSEUDONYM_KEY must be set (16+ characters). It is never stored; keep it with the pilot lead.")
        self.key = key.encode()

    def __call__(self, ids: pd.Series) -> pd.Series:
        u = {i: "R" + hmac.new(self.key, str(i).encode(), hashlib.sha256).hexdigest()[:10] for i in ids.dropna().unique()}
        return ids.map(u)


def telemetry(df: pd.DataFrame, pz: Pseudonymiser, tz: dict[str, str], dropped: list[str]) -> pd.DataFrame:
    cols = {"elder_id", "recorded_at", "received_at", "heart_rate", "spo2", "accel_dyn_g", "signal_quality", "off_wrist", "simulated"}
    df = strip_pii(df, cols, dropped, "telemetry")
    missing = cols - {"simulated"} - set(df.columns)
    if missing:
        raise SystemExit(f"telemetry export is missing columns: {sorted(missing)}")
    if "simulated" in df.columns:
        df = df[~df.simulated.astype(str).str.lower().isin(["true", "t", "1"])]
    df = df[df.accel_dyn_g.notna()]                       # firmware >= 0.6.0 only, like the live detector
    rec = pd.to_datetime(df.recorded_at, utc=True)
    out = pd.DataFrame({"elder_id": df.elder_id.astype(str), "ts_utc": rec.dt.floor("1min"),
                        "received_at_utc": pd.to_datetime(df.received_at, utc=True),
                        "hr": pd.to_numeric(df.heart_rate, errors="coerce"), "spo2": pd.to_numeric(df.spo2, errors="coerce"),
                        "accel_mag": pd.to_numeric(df.accel_dyn_g, errors="coerce"),
                        "quality": pd.to_numeric(df.signal_quality, errors="coerce"),
                        "off_wrist_flag": df.off_wrist.astype(str).str.lower().isin(["true", "t", "1"])})
    g = out.groupby(["elder_id", "ts_utc"], sort=True)
    m = g.agg(received_at_utc=("received_at_utc", "max"), hr=("hr", "median"), spo2=("spo2", "median"),
              accel_mag=("accel_mag", "mean"), quality=("quality", "mean"), off_wrist_flag=("off_wrist_flag", "max")).reset_index()
    # local wall-clock time (the pipeline's day/night logic needs it); naive, like the simulator
    parts = []
    for eid, d in m.groupby("elder_id"):
        z = tz.get(eid, "UTC")
        d = d.assign(ts=d.ts_utc.dt.tz_convert(z).dt.tz_localize(None),
                     received_at=d.received_at_utc.dt.tz_convert(z).dt.tz_localize(None))
        parts.append(d)
    m = pd.concat(parts, ignore_index=True)
    m["person_id"] = pz(m.elder_id)
    m["hr"], m["spo2"] = m.hr.round(), m.spo2.round()
    return m[["person_id", "ts", "received_at", "hr", "spo2", "accel_mag", "quality", "off_wrist_flag"]].sort_values(["person_id", "ts"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--telemetry"); ap.add_argument("--participants"); ap.add_argument("--labels"); ap.add_argument("--detections")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    out = Path(a.out).resolve()
    for i in (a.telemetry, a.participants, a.labels, a.detections):
        if i and out in Path(i).resolve().parents:
            raise SystemExit("--out must not contain the input files (inputs are read-only)")
    out.mkdir(parents=True, exist_ok=True)
    pz = Pseudonymiser(os.environ.get("PILOT_PSEUDONYM_KEY", ""))
    dropped: list[str] = []
    manifest = {"tool": "ml/tools/ingest_real.py", "pseudonym": "R + HMAC-SHA256(PILOT_PSEUDONYM_KEY, elder_id)[:10]", "files": {}}

    tz: dict[str, str] = {}
    if a.participants:
        p = read(a.participants)
        keep = {"elder_id", "timezone", "spo2_scale", "chronic_lung", "beta_blocker", "enrolled_on", "age_band", "sex", "consent_version"}
        p = strip_pii(p, keep, dropped, "participants")
        tz = dict(zip(p.elder_id.astype(str), p.get("timezone", pd.Series("UTC", index=p.index)).fillna("UTC")))
        p["person_id"] = pz(p.elder_id.astype(str))
        p = p.drop(columns=["elder_id", "timezone"], errors="ignore")
        p.to_csv(out / "persons.csv", index=False)
        manifest["files"]["persons.csv"] = len(p)
    if a.telemetry:
        dev = telemetry(read(a.telemetry), pz, tz, dropped)
        dev.to_parquet(out / "device_input.parquet", index=False)
        manifest["files"]["device_input.parquet"] = {"rows": len(dev), "people": int(dev.person_id.nunique()),
                                                     "from": str(dev.ts.min()), "to": str(dev.ts.max())}
    if a.labels:
        e = read(a.labels)
        keep = {"elder_id", "type", "channel", "start", "end", "source", "confirmed_by_role"}
        e = strip_pii(e, keep, dropped, "labels")
        e["person_id"] = pz(e.elder_id.astype(str))
        for c in ("start", "end"):
            z = e.elder_id.astype(str).map(tz).fillna("UTC")
            e[c] = [pd.Timestamp(t).tz_localize(None) if pd.Timestamp(t).tzinfo is None
                    else pd.Timestamp(t).tz_convert(zz).tz_localize(None) for t, zz in zip(e[c], z)]
        e = e.drop(columns=["elder_id"]).sort_values(["person_id", "start"]).reset_index(drop=True)
        e["event_id"] = e.person_id + "-L" + e.groupby("person_id").cumcount().astype(str)
        e["physiological"] = e.type != "other"
        e.to_csv(out / "truth_events.csv", index=False)
        manifest["files"]["truth_events.csv"] = len(e)
    if a.detections:
        d = read(a.detections)
        keep = {"elder_id", "kind", "channel", "tier", "rule", "fired_at"}
        d = strip_pii(d, keep, dropped, "detections")
        d["person_id"] = pz(d.elder_id.astype(str))
        z = d.elder_id.astype(str).map(tz).fillna("UTC")
        d["fired_at"] = [pd.Timestamp(t, tz="UTC").tz_convert(zz).tz_localize(None) if pd.Timestamp(t).tzinfo is None
                         else pd.Timestamp(t).tz_convert(zz).tz_localize(None) for t, zz in zip(d.fired_at, z)]
        d.drop(columns=["elder_id"]).to_csv(out / "shadow_log.csv", index=False)
        manifest["files"]["shadow_log.csv"] = len(d)
    manifest["dropped_columns"] = sorted(set(dropped))
    # nothing written may contain an original id
    raw_ids = set(tz) | (set(read(a.telemetry).elder_id.astype(str)) if a.telemetry else set())
    for f in out.iterdir():
        if f.suffix in (".csv", ".json"):
            txt = f.read_text(encoding="utf8")
            leaked = [i for i in raw_ids if i and i in txt]
            if leaked:
                f.unlink()
                raise SystemExit(f"refusing: {f.name} contained an original id; file removed")
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1))
    print(json.dumps(manifest, indent=1))


if __name__ == "__main__":
    sys.exit(main())

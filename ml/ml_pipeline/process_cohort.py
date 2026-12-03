"""Process one cohort with the exact step 4-7 code in prep.py (no cross-person fitting).

Outputs in data/processed/:
  windows_<name>.parquet   15-min windows + personal features + evaluation labels
  minutes_<name>.parquet   cleaned minute stream (for safety rules), optional
Usage: python ml_pipeline/process_cohort.py <cohort> [--minutes] [--force]
"""
import argparse
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "ml_pipeline"))
import prep  # noqa: E402

HR_TYPES = {"resting_tachycardia", "bradycardia", "gradual_hr_drift"}
SPO2_TYPES = {"hypoxemia_sustained", "gradual_spo2_decline"}


def window_labels(t: pd.DataFrame, ev: pd.DataFrame) -> pd.DataFrame:
    """Truth -> per-window evaluation labels (vectorised)."""
    e = ev[ev.physiological].set_index("event_idx")
    idx = t.event_idx.to_numpy()
    phys = np.isin(idx, e.index.to_numpy())
    etype = np.where(phys, e.type.reindex(idx).to_numpy(), "")
    st, art = t.state.astype(str).to_numpy(), t.artefact.astype(str).to_numpy()
    x = pd.DataFrame({
        "ts": t.ts.to_numpy(), "phys": phys,
        "phys_hr": np.isin(etype, list(HR_TYPES)), "phys_spo2": np.isin(etype, list(SPO2_TYPES)),
        "ev": np.where(phys, idx, -1),
        "true_sleep": st == "sleep", "true_active": np.isin(st, ["light", "walk"]),
        "art_contact": art == "poor_contact", "art_stuck": art == "stuck",
        "art_offwrist": art == "off_wrist", "art_motion": art == "motion",
    })
    g = x.groupby(pd.Grouper(key="ts", freq=prep.WIN, label="right", closed="left"))
    lab = g.mean(numeric_only=True).drop(columns=["ev"])
    lab["event_idx"] = g.ev.max()
    lab = lab.rename(columns={"phys": "y_event", "phys_hr": "y_hr_frac", "phys_spo2": "y_spo2_frac"})
    return lab.rename_axis("win_end").reset_index()


def run(name: str, save_minutes: bool):
    d, out = ROOT / "data" / name, ROOT / "data" / "processed"
    dev = pd.read_parquet(d / "device_input.parquet")
    truth = pd.read_parquet(d / "truth_minute.parquet", columns=["person_id", "ts", "event_idx", "state", "artefact"])
    ev = pd.read_csv(d / "truth_events.csv")
    persons = pd.read_csv(d / "persons.csv").set_index("person_id")
    W, M = [], []
    tg = dict(tuple(truth.groupby("person_id", sort=False)))
    for i, (pid, dp) in enumerate(dev.groupby("person_id", sort=True)):
        sc = int(persons.spo2_scale[pid])
        m, w, pb, rep = prep.process_person(dp, pid, sc)
        lab = window_labels(tg[pid], ev[ev.person_id == pid])
        w = w.merge(lab, on="win_end", how="left")
        w["y"] = (w.y_event >= 0.5).astype("int8")
        w["y_hr"] = (w.y_hr_frac >= 0.5).astype("int8")
        w["y_spo2"] = (w.y_spo2_frac >= 0.5).astype("int8")
        e_ids = w.event_idx.fillna(-1).astype(int)
        w["event_id"] = np.where(e_ids >= 0, pid + "-E" + e_ids.astype(str), "")
        etype = ev[ev.person_id == pid].set_index("event_idx").type
        w["event_type"] = np.where(e_ids >= 0, etype.reindex(e_ids).to_numpy(), "")
        W.append(w)
        if save_minutes:
            M.append(m[["ts", "received_at", "hr", "spo2", "quality", "ctx", "accel_mag"]].assign(person_id=pid))
        if i % 25 == 0:
            print(f"  {name}: {i} people", flush=True)
    pd.concat(W, ignore_index=True).to_parquet(out / f"windows_{name}.parquet", index=False)
    if save_minutes:
        mm = pd.concat(M, ignore_index=True)
        mm["ctx"] = mm.ctx.astype("category")
        mm.to_parquet(out / f"minutes_{name}.parquet", index=False)
    print(f"done {name}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cohort")
    ap.add_argument("--minutes", action="store_true")
    a = ap.parse_args()
    run(a.cohort, a.minutes)

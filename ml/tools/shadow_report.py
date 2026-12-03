"""Score the shadow log against pilot labels: what the detector WOULD have flagged vs what happened.

Inputs (a folder written by tools/ingest_real.py, or by --from-sim):
  device_input.parquet  worn time -> person-days
  truth_events.csv      labelled events (person_id, type, channel, start, end, physiological)
  shadow_log.csv        detections (person_id, kind personal|safety|sensor, channel, tier, rule, fired_at)
Outputs (--out): report.md, events.csv, findings.csv, metrics.json, figures.

An event is caught if a personal or safety finding on its channel fires between its start and 2 h after
its end. A finding that matches no labelled event (any channel, same window) counts as unconfirmed:
during a pilot that is an upper bound on false alerts, because unlabelled real problems exist.
CIs: person-level bootstrap (2000 resamples).

  python tools/shadow_report.py --data data/pilot --out reports/shadow_pilot
  python tools/shadow_report.py --from-sim data/fresh --out reports/shadow_sim_fresh   # demo on synthetic people
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ML = Path(__file__).resolve().parent.parent
GRACE = pd.Timedelta("2h")
CHANNEL = {"hypoxemia_sustained": "spo2", "gradual_spo2_decline": "spo2", "resting_tachycardia": "hr", "bradycardia": "hr",
           "gradual_hr_drift": "hr"}


def build_from_sim(cohort: Path, out: Path, step_h: int = 24):
    """Replay production: assess each person every `step_h` hours on the data received so far, keep every
    finding each run returns (deduplicated), exactly as the backend's 15-minute job stores them."""
    sys.path.insert(0, str(ML / "service"))
    import inference
    dev = pd.read_parquet(cohort / "device_input.parquet")
    persons = pd.read_csv(cohort / "persons.csv").set_index("person_id")
    rows = []
    for i, (pid, d) in enumerate(dev.groupby("person_id")):
        d = d.sort_values("ts").drop_duplicates("ts")
        t0 = d.ts.min() + pd.Timedelta("1D")
        for now in pd.date_range(t0, d.ts.max() + pd.Timedelta(f"{step_h}h"), freq=f"{step_h}h"):
            seen = d[d.received_at <= now]
            if len(seen) < 30:
                continue
            # production only sends scale 1 unless a clinician sets 2; the simulator's prescribed scale stands in for that
            r = inference.assess(seen[inference.INPUT_COLUMNS].reset_index(drop=True), int(persons.spo2_scale[pid]), 0)
            for f in (r.get("personal") or {}).get("flags", []):
                rows.append((pid, "personal", f["channel"], "flag", "gru", f["windowEnd"]))
            for s in r["safety"]:
                rows.append((pid, "safety", s["channel"], s["tier"], s["rule"], s["firedAt"]))
            for n in r["sensor"]["notifications"]:
                rows.append((pid, "sensor", "band", "notice", n["kind"], n["notifiedAt"]))
        if i % 10 == 0:
            print(f"  replayed {i + 1} people", flush=True)
    log = pd.DataFrame(rows, columns=["person_id", "kind", "channel", "tier", "rule", "fired_at"]).drop_duplicates()
    log["fired_at"] = pd.to_datetime(log.fired_at).dt.tz_localize(None)
    out.mkdir(parents=True, exist_ok=True)
    log.to_csv(out / "shadow_log.csv", index=False)
    dev.to_parquet(out / "device_input.parquet", index=False)
    ev = pd.read_csv(cohort / "truth_events.csv")
    ev.to_csv(out / "truth_events.csv", index=False)
    return out


def person_days(dev: pd.DataFrame) -> pd.Series:
    worn = dev[~dev.off_wrist_flag]
    return worn.groupby("person_id").ts.nunique() / 1440


def score(log: pd.DataFrame, ev: pd.DataFrame, pdays: pd.Series):
    ev = ev[ev.physiological.astype(bool)].copy()
    if "channel" not in ev or ev.channel.isna().any():
        ev["channel"] = ev.type.map(CHANNEL)
    ev = ev[ev.person_id.isin(pdays.index)]
    clin = log[log.kind != "sensor"].copy()
    j = clin.reset_index().merge(ev[["person_id", "event_id", "start", "end", "channel"]], on="person_id", suffixes=("", "_ev"))
    j = j[(j.fired_at >= j.start) & (j.fired_at <= j.end + GRACE)]
    clin["matched"] = clin.index.isin(j["index"])
    same = j[j.channel == j.channel_ev]
    first = same.groupby("event_id").fired_at.min()
    ev["detected"] = ev.event_id.isin(first.index)
    ev["first_finding"] = ev.event_id.map(first)
    ev["delay_h"] = (ev.first_finding - ev.start).dt.total_seconds() / 3600
    ev["by"] = ev.event_id.map(same.sort_values("fired_at").groupby("event_id").kind.first())
    pd_total = float(pdays.sum())
    m = {"people": int(len(pdays)), "personDays": round(pd_total, 1), "events": int(len(ev)), "detected": int(ev.detected.sum()),
         "recall": float(ev.detected.mean()) if len(ev) else None,
         "findings": int(len(clin)), "unconfirmed": int((~clin.matched).sum()),
         "unconfirmedPerPersonDay": float((~clin.matched).sum() / pd_total),
         "precision": float(clin.matched.mean()) if len(clin) else None,
         "medianDelayH": float(ev.delay_h.median()) if ev.detected.any() else None,
         "byKind": {k: {"findings": int((clin.kind == k).sum()), "unconfirmedPerPersonDay": float(((clin.kind == k) & ~clin.matched).sum() / pd_total),
                        "firstToCatch": int((ev.by == k).sum())} for k in ("personal", "safety")},
         "sensorNoticesPerPersonDay": float((log.kind == "sensor").sum() / pd_total)}
    # person-level bootstrap
    rng = np.random.default_rng(0)
    people = pdays.index.to_numpy()
    det = ev.groupby("person_id").detected.agg(["sum", "size"]).reindex(people).fillna(0)
    fa = clin[~clin.matched].groupby("person_id").size().reindex(people).fillna(0)
    R, F = [], []
    for _ in range(2000):
        s = rng.choice(people, len(people), replace=True)
        R.append(det.loc[s, "sum"].sum() / max(det.loc[s, "size"].sum(), 1))
        F.append(fa.loc[s].sum() / pdays.loc[s].sum())
    m["recallCi"] = np.percentile(R, [2.5, 97.5]).round(3).tolist()
    m["unconfirmedCi"] = np.percentile(F, [2.5, 97.5]).round(4).tolist()
    return m, ev, clin


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data"); ap.add_argument("--from-sim"); ap.add_argument("--out", required=True)
    a = ap.parse_args()
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    data = build_from_sim(Path(a.from_sim), out / "inputs") if a.from_sim else Path(a.data)
    dev = pd.read_parquet(data / "device_input.parquet")
    ev = pd.read_csv(data / "truth_events.csv", parse_dates=["start", "end"])
    log = pd.read_csv(data / "shadow_log.csv", parse_dates=["fired_at"])
    m, evs, clin = score(log, ev, person_days(dev))
    (out / "metrics.json").write_text(json.dumps(m, indent=1))
    evs.to_csv(out / "events.csv", index=False); clin.to_csv(out / "findings.csv", index=False)

    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(1, 3, figsize=(13, 3.8))
    t = evs.groupby("type").detected.agg(["sum", "size"])
    ax[0].barh(t.index, t["size"], color="#eadbd6", label="labelled"); ax[0].barh(t.index, t["sum"], color="#c4626f", label="caught")
    ax[0].set_title("Labelled events caught, by type", fontsize=10); ax[0].legend(fontsize=8); ax[0].tick_params(labelsize=8)
    if evs.detected.any():
        ax[1].hist(evs.delay_h.dropna(), bins=20, color="#5f8f7a"); ax[1].set_title("Hours from event start to first finding", fontsize=10)
    k = pd.Series({kk: v["unconfirmedPerPersonDay"] for kk, v in m["byKind"].items()} | {"band notices": m["sensorNoticesPerPersonDay"]})
    ax[2].bar(k.index, k.values, color=["#c4626f", "#d9915c", "#8aa8b8"]); ax[2].set_title("Unconfirmed findings / band notices per person-day", fontsize=10)
    for x in ax:
        x.spines[["top", "right"]].set_visible(False)
    fig.tight_layout(); fig.savefig(out / "shadow_report.png", dpi=120); plt.close(fig)

    lines = [f"# Shadow-mode report: `{a.from_sim or a.data}`", "",
             "Nothing in this log reached anyone: these are findings the detector *would* have raised.", "",
             f"- People: {m['people']}, person-days of worn band: {m['personDays']}",
             f"- Labelled events caught: **{m['detected']}/{m['events']}** (recall {m['recall']:.2f}, 95% CI {m['recallCi'][0]:.2f}–{m['recallCi'][1]:.2f})" if m["events"] else "- No labelled events",
             f"- Median delay to first finding: {m['medianDelayH']:.1f} h" if m["medianDelayH"] is not None else "- Median delay: n/a",
             f"- Findings: {m['findings']}, unconfirmed {m['unconfirmed']} = **{m['unconfirmedPerPersonDay']:.3f} per person-day** (CI {m['unconfirmedCi'][0]:.3f}–{m['unconfirmedCi'][1]:.3f}); precision {m['precision']:.2f}" if m["findings"] else "- No findings",
             f"- By path: " + "; ".join(f"{k} {v['findings']} findings, {v['unconfirmedPerPersonDay']:.3f} unconfirmed/pd, first to catch {v['firstToCatch']} events" for k, v in m["byKind"].items()),
             f"- Band notices (check fit, wear reminders): {m['sensorNoticesPerPersonDay']:.3f} per person-day", "",
             "During a pilot, 'unconfirmed' is an upper bound on false alerts: some unlabelled findings may be real.", "",
             "![report](shadow_report.png)", ""]
    (out / "report.md").write_text("\n".join(lines), encoding="utf8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()

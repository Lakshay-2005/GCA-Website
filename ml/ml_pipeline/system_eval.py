"""System-level view: safety layer (v1 / v2) + personal detector, and which sudden events were
truly NEWS2-severe (true SpO2 <= 91 [scale 1] / <= 83 [scale 2], or true HR <= 40, for >= 5 min)."""
import json, sys
from pathlib import Path
import numpy as np, pandas as pd
sys.path.insert(0, str(Path(__file__).parent))
import safety, simulate_ops as S, evaluate as E

def severe_flags(ev, truth, persons):
    out = {}
    for e in ev.itertuples():
        t = truth[(truth.person_id == e.person_id) & (truth.ts >= e.start) & (truth.ts <= e.end)]
        if e.type == "hypoxemia_sustained":
            lim = 91 if persons.spo2_scale[e.person_id] == 1 else 83
            x = (t.true_spo2 <= lim).astype(int)
        else:
            x = (t.true_hr <= 40).astype(int)
        run = x.groupby((x != x.shift()).cumsum()).transform("sum") * x
        out[e.event_id] = bool((run >= 5).any())
    return out

def safety_layer(ppl, root, out_dir, q_min=75.0, confirm_min=10, scale2_policy=True, cohort="main"):
    v1 = pd.read_parquet(out_dir / f"safety_alerts_{cohort}.parquet"); v1 = v1[v1.person_id.isin(ppl)]
    mins = pd.read_parquet(out_dir / f"minutes_{cohort}.parquet", filters=[("person_id", "in", list(ppl))])
    sc = pd.read_csv(root / f"data/{cohort}/persons.csv").set_index("person_id").spo2_scale
    kw = dict(q_min=q_min, confirm_min=confirm_min)
    conf = pd.concat([safety.safety_alerts_v2(g, p, int(sc[p]), **kw) for p, g in mins.groupby("person_id")], ignore_index=True)
    rev = safety.review_triggers(conf)
    truth = pd.read_parquet(root / f"data/{cohort}/truth_minute.parquet", columns=["person_id", "ts", "true_spo2", "true_hr", "state"],
                            filters=[("person_id", "in", list(ppl))])
    ev = pd.read_csv(root / f"data/{cohort}/truth_events.csv", parse_dates=["start", "end"]); ev = ev[ev.physiological & ev.person_id.isin(ppl)]
    persons = pd.read_csv(root / f"data/{cohort}/persons.csv").set_index("person_id")
    clin = S.simulate_clinician(rev, truth, mins, ev, persons=persons, scale2_policy=scale2_policy)
    fin = pd.concat([safety.safety_alerts_reviewed(g, p, int(sc[p]), clin, **kw) for p, g in mins.groupby("person_id")], ignore_index=True)
    return v1[v1.tier == "urgent"], conf, fin, ev, truth, clin

def caught(alerts, e, fam):
    a = alerts[(alerts.person_id == e.person_id) & (alerts.rule.map(safety.FAMILY) == fam) &
               (alerts.fired_at >= e.start) & (alerts.fired_at <= e.end + pd.Timedelta("2h"))]
    return a.fired_at.min() if len(a) else pd.NaT

if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent; out = root / "data/processed"
    split = json.loads((root / "ml_pipeline/split_persons.json").read_text())
    persons = pd.read_csv(root / "data/main/persons.csv").set_index("person_id")
    ppl = split["train"] + split["val"]
    v1, v2, v3, ev, truth, clin = safety_layer(ppl, root, out)
    sudden = ev[ev.type.isin(["hypoxemia_sustained", "bradycardia"])]
    sev = severe_flags(sudden, truth, persons)
    rows = []
    def n_false(a):
        f = 0
        for r in a.itertuples():
            e = ev[ev.person_id == r.person_id]
            f += int(not ((e.start <= r.fired_at) & (r.fired_at <= e.end + pd.Timedelta("2h"))).any())
        return f
    pdays = 42 * len(ppl)
    print("false urgent alerts / person-day:", {k: round(n_false(a) / pdays, 3) for k, a in [("v1", v1), ("v2", v2), ("v3", v3)]})
    print("reviews:", len(clin), "changed:", int(((clin.spo2_offset < 0) | clin.hr_low_limit.notna()).sum()))
    for e in sudden.itertuples():
        fam = "spo2_low" if e.type == "hypoxemia_sustained" else "hr_low"
        rows.append({"event_id": e.event_id, "person_id": e.person_id, "type": e.type, "magnitude": e.magnitude,
                     "severe_news2": sev[e.event_id], "split": "val" if e.person_id in split["val"] else "train",
                     "v1": caught(v1, e, fam), "v2": caught(v2, e, fam), "v3": caught(v3, e, fam), "start": e.start})
    r = pd.DataFrame(rows)
    for c in ["v1", "v2", "v3"]:
        r[c + "_delay_min"] = (r[c] - r.start).dt.total_seconds() / 60
    r.to_csv(out / "safety_sudden_events_trainval.csv", index=False)
    s = r.groupby("severe_news2")[["v1", "v2", "v3"]].agg(lambda x: x.notna().sum())
    s["n"] = r.groupby("severe_news2").size()
    print(s)
    print("median delay (min) on severe:", r[r.severe_news2][["v1_delay_min", "v2_delay_min", "v3_delay_min"]].median().round(1).to_dict())
    print("severe missed by v3:\n", r[r.severe_news2 & r.v3.isna()][["event_id", "type", "magnitude", "split", "v1", "v2"]])


def score_config(ppl, root, out, persons, **cfg):
    v1, v2, v3, ev, truth, clin = safety_layer(ppl, root, out, **cfg)
    sudden = ev[ev.type.isin(["hypoxemia_sustained", "bradycardia"])]
    sev = severe_flags(sudden, truth, persons)
    def nf(a):
        f = 0
        for r in a.itertuples():
            e = ev[ev.person_id == r.person_id]
            f += int(not ((e.start <= r.fired_at) & (r.fired_at <= e.end + pd.Timedelta("2h"))).any())
        return f
    res = {}
    for name, a in [("v1", v1), ("v2", v2), ("v3", v3)]:
        det = [caught(a, e, "spo2_low" if e.type == "hypoxemia_sustained" else "hr_low") for e in sudden.itertuples()]
        d = pd.Series(det, index=sudden.event_id.values)
        sv = [k for k, v in sev.items() if v]
        res[name] = {"false_per_pd": nf(a) / (42 * len(ppl)), "severe_caught": int(d[sv].notna().sum()), "n_severe": len(sv),
                     "median_delay_min": float(((d[sv] - sudden.set_index("event_id").start[sv]).dt.total_seconds() / 60).median())}
    res["reviews"] = int(len(clin)); res["reviews_changed"] = int(((clin.spo2_offset < 0) | clin.hr_low_limit.notna() | clin.set_scale2).sum()) if len(clin) else 0
    return res, (v1, v2, v3, clin)

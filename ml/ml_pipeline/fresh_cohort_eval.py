"""Step 15 re-evaluation on a FRESH, untouched simulated cohort (Override recorded in PIPELINE.md).

The final test set was used once (touch 1) and is not read here. This cohort was generated for this
run only: `wristsim.py --n 40 --seed 3141 --prefix F --out data/fresh`. Thresholds, weights and the
safety configuration are the frozen ones; nothing is tuned on these people.

Compares
  before      the system frozen at Gate C (feedback x1.15 multiplicative, no review-today tier)
  after       feedback in logit space (cap 0.995) + Scale-2 'review today' tier
  production  what ml/service does: no feedback learning; review-today reported separately

  python ml_pipeline/process_cohort.py fresh --minutes   (once)
  python ml_pipeline/fresh_cohort_eval.py
"""
from __future__ import annotations

import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

import dl  # noqa: E402
import evaluate as E  # noqa: E402
import final_system as F  # noqa: E402
import safety  # noqa: E402
import simulate_ops as S  # noqa: E402
import system_eval as SE  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "processed"
COHORT, SEED = "fresh", 3141
COLS = ["person_id", "win_end", "issued_at", "historical", "channel"]


def ensure_v1_safety():
    p = OUT / f"safety_alerts_{COHORT}.parquet"
    if p.exists():
        return
    mins = pd.read_parquet(OUT / f"minutes_{COHORT}.parquet")
    sc = pd.read_csv(ROOT / f"data/{COHORT}/persons.csv").set_index("person_id").spo2_scale
    pd.concat([safety.safety_alerts(g, pid, int(sc[pid])) for pid, g in mins.groupby("person_id")],
              ignore_index=True).to_parquet(p, index=False)


def review_today(people, persons, clin, cal_start):
    mins = pd.read_parquet(OUT / f"minutes_{COHORT}.parquet", filters=[("person_id", "in", list(people))])
    out = []
    for pid, g in mins.groupby("person_id"):
        g = g.sort_values("ts")
        if int(persons.spo2_scale[pid]) == 2:
            out.append(safety.review_today_alerts(g, pid, 2))
        elif len(clin) and pid in set(clin[clin.set_scale2].person_id):
            since = clin[(clin.person_id == pid) & clin.set_scale2].completed_at.min()
            out.append(safety.review_today_alerts(g, pid, 2, since=since))
    rt = pd.concat(out, ignore_index=True) if out else pd.DataFrame(columns=["person_id", "fired_at", "available_at", "channel"])
    rt = rt.rename(columns={"fired_at": "win_end"}).assign(issued_at=lambda d: pd.to_datetime(d.available_at), historical=False)
    return rt[rt.win_end >= rt.person_id.map(cal_start)]


def summ(res):
    s = res["summary"]
    return {"events": s["n_events"], "detected": s["detected"], "recall": s["recall"], "falseAlerts": s["false_alerts"],
            "faPerPersonDay": s["fa_per_person_day"], "precision": s["precision"], "medianDelayH": s["median_delay_h"]}


def main():
    ensure_v1_safety()
    w = pd.read_parquet(OUT / f"windows_{COHORT}.parquet")
    people = sorted(w.person_id.unique())
    persons = pd.read_csv(ROOT / f"data/{COHORT}/persons.csv").set_index("person_id")
    m = E.monitoring_frame(w)
    cal_start = m.groupby("person_id").win_end.min()
    ev = E.load_events([COHORT], ROOT)
    ev = ev[ev.person_id.isin(people)]
    model = F.load_model()
    sc = dl.scores_for_frame(model, dl.SeqData(w), m)

    sres, (v1, v2, v3, clin) = SE.score_config(people, ROOT, OUT, persons, cohort=COHORT, **F.FROZEN["safety"])
    sa = v3.rename(columns={"fired_at": "win_end"}).assign(issued_at=lambda d: pd.to_datetime(d.available_at), historical=False)
    sa = sa[sa.win_end >= sa.person_id.map(cal_start)]
    rt = review_today(people, persons, clin, cal_start)

    def personal(learn, mode):
        return pd.concat([S.feedback_episodes(m, sc[c], F.FROZEN["thr"][c], c, ev, learn=learn, mode=mode) for c in ("hr", "spo2")],
                         ignore_index=True)

    pers = {"before": personal(True, "multiplicative"), "after": personal(True, "logit"), "production": personal(False, "logit")}
    configs = {
        "before": pd.concat([pers["before"][COLS], sa[COLS]], ignore_index=True),
        "after": pd.concat([pers["after"][COLS], sa[COLS], rt[COLS]], ignore_index=True),
        "production": pd.concat([pers["production"][COLS], sa[COLS], rt[COLS]], ignore_index=True),
        "production_urgent_only": pd.concat([pers["production"][COLS], sa[COLS]], ignore_index=True),
    }
    res = {k: E.match(a, ev, m) for k, a in configs.items()}
    rt_match = E.match(rt[COLS], ev, m) if len(rt) else None
    ci = {k: E.bootstrap_ci(r, m, n=500) for k, r in res.items()}

    # P088-type: SpO2 events in people on Scale 2 at the time (simulator or simulated clinician) whose
    # true minimum stays above 83 % (not Scale-2 urgent).
    truth = pd.read_parquet(ROOT / f"data/{COHORT}/truth_minute.parquet", columns=["person_id", "ts", "true_spo2"])
    s2_since = {p: pd.Timestamp.min for p in persons.index[persons.spo2_scale == 2]}
    if len(clin):
        for r in clin[clin.set_scale2].itertuples():
            s2_since.setdefault(r.person_id, r.completed_at)
    p088 = []
    for e in ev[ev.type.isin(["hypoxemia_sustained", "gradual_spo2_decline"])].itertuples():
        if e.person_id not in s2_since or e.start < s2_since[e.person_id]:
            continue
        t = truth[(truth.person_id == e.person_id) & (truth.ts >= e.start) & (truth.ts <= e.end)]
        lo = float(t.true_spo2.rolling(5).median().min())
        row = {"event": e.event_id, "type": e.type, "trueMin5": round(lo, 1), "scale2Urgent": lo <= 83}
        for k in ("before", "after", "production"):
            d = res[k]["events"].set_index("event_id")
            row[k] = bool(d.detected.get(e.event_id, False)) if e.event_id in d.index else None
        row["reviewToday"] = bool(len(rt[(rt.person_id == e.person_id) & (rt.win_end >= e.start) & (rt.win_end <= e.end + E.GRACE)]))
        p088.append(row)

    out = {
        "cohort": COHORT, "seed": SEED, "people": len(people), "personDays": round(float(E.person_days(m).sum()), 1),
        "frozen": F.FROZEN, "configs": {k: {**summ(r), **ci[k]} for k, r in res.items()},
        "reviewToday": {"notifications": int(len(rt)), "perPersonDay": len(rt) / float(E.person_days(m).sum()),
                        "true": int(rt_match["alerts"]["true"].sum()) if rt_match else 0},
        "feedback": {k: {"maxThreshold": {c: float(v[v.channel == c].thr_eff.max()) if (v.channel == c).any() else None for c in ("hr", "spo2")}}
                     for k, v in pers.items()},
        "safety": sres, "p088Type": p088,
    }
    (ROOT / "ml_pipeline" / "fresh_cohort_results.json").write_text(json.dumps(out, indent=1, default=float))

    # figure
    fig, ax = plt.subplots(1, 2, figsize=(10, 3.8))
    names = ["before", "after", "production"]
    lab = ["Before\n(Gate C)", "After\n(logit feedback\n+ review today)", "Production\n(no feedback)"]
    col = ["#b8a9a3", "#c4626f", "#5f8f7a"]
    rec = [res[k]["summary"]["recall"] for k in names]
    fa = [res[k]["summary"]["fa_per_person_day"] for k in names]
    err_r = np.array([[rec[i] - ci[k]["recall_ci"][0], ci[k]["recall_ci"][1] - rec[i]] for i, k in enumerate(names)]).T
    err_f = np.array([[fa[i] - ci[k]["fa_pd_ci"][0], ci[k]["fa_pd_ci"][1] - fa[i]] for i, k in enumerate(names)]).T
    ax[0].bar(lab, rec, color=col, yerr=err_r, capsize=4); ax[0].set_ylim(0, 1.05); ax[0].set_title("Events caught (recall), 95% CI")
    ax[1].bar(lab, fa, color=col, yerr=err_f, capsize=4); ax[1].set_title("False alerts per person-day, 95% CI")
    for a in ax:
        a.spines[["top", "right"]].set_visible(False); a.tick_params(axis="x", labelsize=8)
    fig.suptitle(f"Fresh cohort: {len(people)} new simulated people (seed {SEED}), frozen thresholds, no retuning", fontsize=10)
    fig.tight_layout(); fig.savefig(ROOT / "ml_pipeline/figures/15_fresh_cohort.png", dpi=130); plt.close(fig)

    print(json.dumps({k: {kk: (round(vv, 3) if isinstance(vv, float) else vv) for kk, vv in v.items()} for k, v in out["configs"].items()}, indent=1))
    print("review today:", out["reviewToday"]); print("feedback max thr:", out["feedback"]); print("P088-type:", p088)


if __name__ == "__main__":
    main()

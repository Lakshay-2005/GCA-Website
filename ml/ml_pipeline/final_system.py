"""Run the FROZEN system (GRU personal path + feedback learning + tuned safety layer) on a set of people."""
from pathlib import Path
import numpy as np, pandas as pd, torch
import dl, evaluate as E, simulate_ops as S, system_eval as SE, models

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "processed"
FROZEN = {"thr": {"hr": 0.878103, "spo2": 0.975535}, "persist": 1, "model": "gru",
          "safety": {"q_min": 80.0, "confirm_min": 15, "scale2_policy": True}}


def load_model():
    m = dl.CalibGRU(); m.load_state_dict(torch.load(ROOT / "models/gru.pt")); m.eval()
    return m


def shared_reference(split):
    w_main = pd.read_parquet(OUT / "windows_main.parquet")
    w_tr = pd.concat([w_main[w_main.person_id.isin(split["train"])], pd.read_parquet(OUT / "windows_train_extra.parquet")])
    runs = pd.read_csv(ROOT / "ml_pipeline/runs_val.csv")
    ra = runs[runs.model == "A_shared"].iloc[0]
    return models.SharedThresholds().fit(w_tr), {"hr": float(ra.thr_hr), "spo2": float(ra.thr_spo2)}


def run_system(w, cohort, people, model, refA=None):
    people = list(people)
    m = E.monitoring_frame(w)
    ev = E.load_events([cohort], ROOT)
    ev = ev[ev.person_id.isin(people)]
    sc = dl.scores_for_frame(model, dl.SeqData(w), m)
    pers = pd.concat([S.feedback_episodes(m, sc[c], FROZEN["thr"][c], c, ev, learn=True) for c in ("hr", "spo2")], ignore_index=True)
    persons = pd.read_csv(ROOT / f"data/{cohort}/persons.csv").set_index("person_id")
    sres, (v1, v2, v3, clin) = SE.score_config(people, ROOT, OUT, persons, cohort=cohort, **FROZEN["safety"])
    sa = v3.rename(columns={"fired_at": "win_end"}).assign(issued_at=lambda d: pd.to_datetime(d.available_at), historical=False)
    sa = sa[sa.win_end >= sa.person_id.map(m.groupby("person_id").win_end.min())]
    cols = ["person_id", "win_end", "issued_at", "historical", "channel"]
    system = E.match(pd.concat([pers[cols], sa[cols]], ignore_index=True), ev, m)
    out = {"people": len(people), "system": system["summary"], "system_ci": E.bootstrap_ci(system, m, n=500),
           "personal_only": E.match(pers, ev, m)["summary"], "safety": sres, "events": system["events"],
           "alerts": system["alerts"]}
    if refA is not None:
        out["ref_A_shared_personal_only"] = E.apply_thresholds(m, refA[0].scores(m), refA[1], ev)["summary"]
    return out

"""Build the website's model card from the pipeline's recorded artefacts (no model is run here).

Reads ml_pipeline/model_summary.json (validation leaderboard), test_results.json (the single
final-test run, touch 1) and, if present, fresh_cohort_results.json (step 15 re-evaluation on
untouched people). Writes frontend/src/data/model-card.json and copies a few figures to
frontend/public/ml/.  python tools/export_model_card.py
"""
import json
import re
import shutil

import pandas as pd
from pathlib import Path

ML = Path(__file__).resolve().parent.parent
P = ML / "ml_pipeline"
FE = ML.parent / "frontend"
FIGS = {"14_final_test.png": "Final test vs. shifted population", "12_system_level.png": "Whole system on validation people",
        "12_recall_vs_budget.png": "Recall at each false-alert budget (validation)", "13_gru_calibration.png": "GRU score calibration (validation)",
        "07_calibration_length.png": "How many calibration days are enough", "12_by_event_type.png": "Detection by event type (validation)"}


def r(x, n=3):
    return None if x is None or x != x else round(float(x), n)


def summ(s):
    return {"events": s["n_events"], "detected": s["detected"], "recall": r(s["recall"]), "faPerPersonDay": r(s["fa_per_person_day"]),
            "precision": r(s["precision"]), "medianDelayH": r(s["median_delay_h"], 1)}


def cohort(d):
    return {"people": d["people"], "system": summ(d["system"]), "systemCi": {k: [r(v[0]), r(v[1])] for k, v in d["system_ci"].items()},
            "personalOnly": summ(d["personal_only"]), "sharedBaseline": summ(d["ref_A_shared_personal_only"]),
            "safety": {k: {"faPerPersonDay": r(v["false_per_pd"]), "severeCaught": v["severe_caught"], "severe": v["n_severe"], "medianDelayMin": r(v["median_delay_min"], 1)}
                       for k, v in d["safety"].items() if k.startswith("v")}}


def main():
    ms = json.loads((P / "model_summary.json").read_text())
    tr = json.loads((P / "test_results.json").read_text())
    pipe = (P / "PIPELINE.md").read_text(encoding="utf8")
    gates = [{"gate": m[0], "status": m[1].strip()} for m in re.findall(r"^- Gate ([A-D]): ([^\n]+)", pipe, re.M)]
    board = [{"detector": x["detector"], "detected": x["events detected"], "recall": r(x["recall"]),
              "faPerPersonDay": r(x["false alerts / person-day"]), "precision": r(x["precision"]), "medianDelayH": r(x["median delay (h)"], 1)}
             for x in ms["leaderboard"]]
    card = {
        "model": "gru-frozen-2026-12-03",
        "source": "ml/ml_pipeline (synthetic wristsim cohorts; no real patient data)",
        "frozen": {"thresholds": {"hr": 0.878103, "spo2": 0.975535}, "safety": {"qualityMin": 80, "confirmMin": 15}, "spo2Scale": 1,
                   "status": "placeholder until clinician sign-off"},
        "leaderboard": board,
        "validation": summ(tr["validation"]),
        "test": cohort(tr["main"]),
        "shifted": cohort(tr["shifted"]),
        "gates": gates,
        "figures": [],
    }
    fresh = P / "fresh_cohort_results.json"
    if fresh.exists():
        f = json.loads(fresh.read_text())
        lab = {"before": "Before (as frozen at Gate C)", "after": "After: logit feedback + review-today tier",
               "production": "Production config (no feedback learning)"}
        card["fresh"] = {
            "seed": f["seed"], "people": f["people"], "personDays": f["personDays"],
            "note": "Override recorded in PIPELINE.md; the final test set was not re-run.",
            "rows": [{"label": lab[k], "detected": f"{c['detected']}/{c['events']}", "recall": r(c["recall"]),
                      "recallCi": [r(x) for x in c["recall_ci"]], "faPerPersonDay": r(c["faPerPersonDay"]),
                      "faCi": [r(x) for x in c["fa_pd_ci"]], "precision": r(c["precision"])} for k, c in f["configs"].items() if k in lab],
            "reviewToday": f["reviewToday"],
            "safetySevere": {k: f"{v['severe_caught']}/{v['n_severe']}" for k, v in f["safety"].items() if k.startswith("v")},
            "p088Type": f["p088Type"],
        }
    rep = ML / "reports" / "shadow_sim_fresh"
    if (rep / "metrics.json").exists():
        sm = json.loads((rep / "metrics.json").read_text())
        fnd = pd.read_csv(rep / "findings.csv")
        s = fnd[fnd.kind == "safety"]
        unc = lambda q: r(float((q & ~fnd.matched).sum()) / sm["personDays"])  # noqa: E731
        card["replay"] = {"people": sm["people"], "personDays": sm["personDays"], "detected": f"{sm['detected']}/{sm['events']}",
                          "recall": r(sm["recall"]), "recallCi": sm["recallCi"], "medianDelayH": r(sm["medianDelayH"], 1),
                          "unconfirmedPerPersonDay": r(sm["unconfirmedPerPersonDay"]), "precision": r(sm["precision"]),
                          "personal": r(sm["byKind"]["personal"]["unconfirmedPerPersonDay"]),
                          "safetyCaution": unc((fnd.kind == "safety") & (fnd.tier == "caution")),
                          "safetyUrgent": unc((fnd.kind == "safety") & (fnd.tier == "urgent")),
                          "bandNotices": r(sm["sensorNoticesPerPersonDay"])}
        shutil.copy(rep / "shadow_report.png", FE / "public" / "ml" / "15_shadow_replay.png")
    for f, title in FIGS.items():
        shutil.copy(P / "figures" / f, FE / "public" / "ml" / f)
        card["figures"].append({"src": f"/ml/{f}", "title": title})
    for f in sorted((P / "figures").glob("15_*.png")) + ([FE / "public" / "ml" / "15_shadow_replay.png"] if "replay" in card else []):
        if f.name == "15_shadow_replay.png":
            card["figures"].append({"src": "/ml/15_shadow_replay.png", "title": "Production replay on the fresh cohort (shadow log vs truth)"})
            continue
        shutil.copy(f, FE / "public" / "ml" / f.name)
        names = {"15_fresh_cohort": "Fresh cohort (seed 3141): before vs after, frozen thresholds",
                 "15_gru_recalibration": "GRU recalibration: predicted vs observed (validation, 5-fold CV)"}
        card["figures"].append({"src": f"/ml/{f.name}", "title": names.get(f.stem, f.stem[3:].replace("_", " "))})
    (FE / "src" / "data" / "model-card.json").write_text(json.dumps(card, indent=1, ensure_ascii=False, allow_nan=False), encoding="utf8")
    print("model card:", len(board), "detectors,", len(card["figures"]), "figures, fresh:", fresh.exists())


if __name__ == "__main__":
    main()

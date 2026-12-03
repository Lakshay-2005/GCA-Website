"""Post-hoc probability calibration for the frozen GRU (Platt and isotonic), saved next to the weights.

Fit on the 20 VALIDATION people's monitoring windows (the same people the thresholds were chosen on;
test people are never read). Method chosen per channel by person-grouped 5-fold CV log-loss on those
people. Checked out of sample on the fresh cohort (seed 3141) if it is processed.
Both maps are monotonic, so alert decisions at the frozen thresholds do not change: the calibrated
value is for interpretation and monitoring only and is never shown to users.

Writes models/gru_calibration.json with a reload check (probe inputs + expected outputs) that
ml/service verifies at startup.   python tools/recalibrate_gru.py
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from sklearn.isotonic import IsotonicRegression  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.model_selection import GroupKFold  # noqa: E402

ML = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ML / "ml_pipeline"))
import dl  # noqa: E402
import evaluate as E  # noqa: E402
import final_system as F  # noqa: E402

OUT = ML / "models" / "gru_calibration.json"
PROBE = [0.01, 0.1, 0.3, 0.5, 0.7, 0.85, 0.878103, 0.9, 0.95, 0.975535, 0.99, 0.999]


def logit(p):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return np.log(p / (1 - p))


def apply(cal: dict, p: np.ndarray) -> np.ndarray:
    """Same code path ml/service uses (kept dependency-free)."""
    p = np.asarray(p, float)
    if cal["method"] == "platt":
        return 1 / (1 + np.exp(-(cal["a"] * logit(p) + cal["b"])))
    return np.interp(p, cal["x"], cal["y"])


def fit(method, s, y):
    if method == "platt":
        lr = LogisticRegression(C=1e6).fit(logit(s)[:, None], y)
        return {"method": "platt", "a": float(lr.coef_[0, 0]), "b": float(lr.intercept_[0])}
    iso = IsotonicRegression(out_of_bounds="clip", y_min=1e-4, y_max=1 - 1e-4).fit(s, y)
    return {"method": "isotonic", "x": iso.X_thresholds_.round(6).tolist(), "y": iso.y_thresholds_.round(6).tolist()}


def ece(p, y, bins=10):
    e = np.clip((p * bins).astype(int), 0, bins - 1)
    return float(sum(abs(p[e == b].mean() - y[e == b].mean()) * (e == b).mean() for b in range(bins) if (e == b).any()))


def metrics(p, y):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return {"ece": round(ece(p, y), 4), "brier": round(float(np.mean((p - y) ** 2)), 5),
            "logloss": round(float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p))), 5), "n": int(len(y)), "positives": int(y.sum())}


def frame(w):
    m = E.monitoring_frame(w)
    sc = dl.scores_for_frame(F.load_model(), dl.SeqData(w), m)
    return m, sc


def main():
    split = json.loads((ML / "ml_pipeline/split_persons.json").read_text())
    w = pd.read_parquet(ML / "data/processed/windows_main.parquet")
    m, sc = frame(w[w.person_id.isin(split["val"])])
    fresh_p = ML / "data/processed/windows_fresh.parquet"
    fresh = frame(pd.read_parquet(fresh_p)) if fresh_p.exists() else None
    out = {"model": "gru-frozen-2026-12-03", "fitOn": "20 validation people (main cohort)", "channels": {}, "report": {}}
    fig, axes = plt.subplots(1, 2, figsize=(10, 4))
    for ax, c in zip(axes, ("hr", "spo2")):
        ok = np.isfinite(sc[c])
        s, y, g = sc[c][ok], m[f"y_{c}"].to_numpy()[ok].astype(float), m.person_id.to_numpy()[ok]
        cv = {}
        for meth in ("platt", "isotonic"):
            pred = np.zeros_like(s)
            for tr, te in GroupKFold(5).split(s, y, g):
                pred[te] = apply(fit(meth, s[tr], y[tr]), s[te])
            cv[meth] = metrics(pred, y)
        best = min(cv, key=lambda k: cv[k]["logloss"])
        cal = fit(best, s, y)
        cal["thresholdMapsTo"] = round(float(apply(cal, [F.FROZEN["thr"][c]])[0]), 4)
        cal["probe"] = PROBE
        cal["expected"] = [round(float(v), 6) for v in apply(cal, PROBE)]
        assert np.all(np.diff(apply(cal, np.linspace(0, 1, 2001))) >= -1e-12), "calibration must be monotonic"
        out["channels"][c] = cal
        rep = {"validation_raw": metrics(s, y), "validation_cv": cv, "chosen": best}
        if fresh:
            fm, fsc = fresh
            fo = np.isfinite(fsc[c])
            fs, fy = fsc[c][fo], fm[f"y_{c}"].to_numpy()[fo].astype(float)
            rep["fresh_raw"], rep["fresh_calibrated"] = metrics(fs, fy), metrics(apply(cal, fs), fy)
        out["report"][c] = rep
        # reliability plot (validation CV predictions of the chosen method, and raw)
        for lab, p, st in (("raw", s, "o--"), (f"{best} (5-fold CV)", None, "o-")):
            if p is None:
                p = np.zeros_like(s)
                for tr, te in GroupKFold(5).split(s, y, g):
                    p[te] = apply(fit(best, s[tr], y[tr]), s[te])
            q = np.quantile(p, np.linspace(0, 1, 11))
            b = np.clip(np.searchsorted(q, p, side="right") - 1, 0, 9)
            ax.plot([p[b == k].mean() for k in range(10) if (b == k).any()], [y[b == k].mean() for k in range(10) if (b == k).any()], st, label=lab, ms=4)
        ax.plot([0, 1], [0, 1], color="#999", lw=0.8)
        ax.set_title(f"{c.upper()}: predicted vs observed (validation)"); ax.set_xlabel("predicted"); ax.set_ylabel("observed share"); ax.legend(fontsize=8)
        ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout(); fig.savefig(ML / "ml_pipeline/figures/15_gru_recalibration.png", dpi=130); plt.close(fig)
    body = json.dumps(out["channels"], sort_keys=True).encode()
    out["sha256"] = hashlib.sha256(body).hexdigest()
    OUT.write_text(json.dumps(out, indent=1))
    # reload-reproduce check, same as the service does
    back = json.loads(OUT.read_text())
    for c, cal in back["channels"].items():
        assert np.allclose(apply(cal, cal["probe"]), cal["expected"], atol=1e-6), c
    assert hashlib.sha256(json.dumps(back["channels"], sort_keys=True).encode()).hexdigest() == back["sha256"]
    print(json.dumps({c: {"chosen": r["chosen"], "thrMapsTo": out["channels"][c]["thresholdMapsTo"],
                          **{k: r[k] for k in r if k not in ("validation_cv", "chosen")}} for c, r in out["report"].items()}, indent=1))
    print("reload check OK")


if __name__ == "__main__":
    main()

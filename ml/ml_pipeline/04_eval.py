import marimo

__generated_with = "0.17.0"
app = marimo.App(width="full")


@app.cell
def _():
    import sys, json
    from pathlib import Path
    import numpy as np
    import pandas as pd
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    ROOT = Path(__file__).resolve().parent.parent
    sys.path.insert(0, str(ROOT / "ml_pipeline"))
    import guard, evaluate as E, simulate_ops as S, system_eval as SE, models
    STATE, OUT = ROOT / "ml_pipeline", ROOT / "data" / "processed"
    FROZEN = {"thr": {"hr": 0.878103, "spo2": 0.975535}, "persist": 1, "model": "gru",
              "safety": {"q_min": 80.0, "confirm_min": 15, "scale2_policy": True}}
    return E, FROZEN, OUT, ROOT, S, SE, STATE, guard, json, models, np, pd, plt


@app.cell
def _(E, FROZEN, OUT, ROOT, S, json, pd):
    # Rebuild the frozen system's alerts on VALIDATION people for error analysis (step 13)
    split = json.loads((ROOT / "ml_pipeline/split_persons.json").read_text())
    w_main = pd.read_parquet(OUT / "windows_main.parquet")
    w_val = w_main[w_main.person_id.isin(split["val"])]
    m_val = E.monitoring_frame(w_val)
    ev_val = E.load_events(["main"], ROOT).query("person_id in @split['val']")
    _s = pd.read_parquet(OUT / "scores_val_gru.parquet").set_index(["person_id", "win_end"]).reindex(
        pd.MultiIndex.from_frame(m_val[["person_id", "win_end"]]))
    sc_val = {"hr": _s.hr.to_numpy(), "spo2": _s.spo2.to_numpy()}
    _pers = pd.concat([S.feedback_episodes(m_val, sc_val[c], FROZEN["thr"][c], c, ev_val, learn=True) for c in ("hr", "spo2")], ignore_index=True)
    _pers["path"] = "personal"
    _sa = pd.read_parquet(OUT / "safety_v3_alerts_trainval.parquet").query("person_id in @split['val']")
    _sa = _sa.rename(columns={"fired_at": "win_end"}).assign(issued_at=lambda d: pd.to_datetime(d.available_at), historical=False, path="safety")
    _sa = _sa[_sa.win_end >= _sa.person_id.map(m_val.groupby("person_id").win_end.min())]
    alerts_val = pd.concat([_pers, _sa[["person_id", "win_end", "issued_at", "historical", "channel", "path", "rule"]]], ignore_index=True)
    res_val = E.match(alerts_val, ev_val, m_val)
    res_val["summary"]
    return alerts_val, ev_val, m_val, res_val, sc_val, split, w_main, w_val


@app.cell
def _(ROOT, STATE, guard, np, pd, plt, res_val, split, w_val):
    # Step 13a — missed events: why?
    _p = pd.read_csv(ROOT / "data/main/persons.csv").set_index("person_id")
    _e = res_val["events"].copy()
    _rows = []
    for _r in _e.itertuples():
        _w = w_val[(w_val.person_id == _r.person_id) & (w_val.win_end > _r.start) & (w_val.win_end <= _r.end)]
        _ch = "hr" if _r.channel == "hr" else "spo2"
        _rows.append({"event_id": _r.event_id, "type": _r.type, "magnitude": _r.magnitude, "detected": _r.detected,
                      "delay_h": _r.delay_h, "duration_h": (_r.end - _r.start).total_seconds() / 3600,
                      "usable_frac": float((_w[f"{_ch}_n"] >= 5).mean()) if len(_w) else 0.0,
                      "peak_abs_z_1h": float(_w[f"{_ch}_z_1h"].abs().max()) if len(_w) else np.nan,
                      "chronic_lung": bool(_p.chronic_lung[_r.person_id]), "beta_blocker": bool(_p.beta_blocker[_r.person_id])})
    event_table = pd.DataFrame(_rows)
    missed = event_table[~event_table.detected]
    _f, _ax = plt.subplots(1, 2, figsize=(13, 4))
    for _d, _c in [(True, "C0"), (False, "C3")]:
        _x = event_table[event_table.detected == _d]
        _ax[0].scatter(_x.peak_abs_z_1h, _x.usable_frac, c=_c, label="detected" if _d else "missed", s=40)
    _ax[0].set_xlabel("peak |z| vs personal baseline during event (1 h)"); _ax[0].set_ylabel("usable data during event"); _ax[0].legend()
    _ax[0].set_title("Validation events: signal strength vs data available")
    _ax[1].scatter(event_table.duration_h, event_table.delay_h, c=np.where(event_table.type.str.startswith("gradual"), "C2", "C1"))
    _ax[1].set_xscale("log"); _ax[1].set_yscale("log"); _ax[1].set_xlabel("event duration (h)"); _ax[1].set_ylabel("detection delay (h)")
    _ax[1].set_title("Delay vs duration (green = gradual)")
    guard.fig(13, "missed_events", _f,
              f"{len(missed)} of {len(event_table)} validation events were missed: "
              + "; ".join(f"{r.type} (magnitude {r.magnitude:.1f}, peak |z| {r.peak_abs_z_1h:.1f}, usable data {r.usable_frac:.0%})" for r in missed.itertuples())
              + ". Detected events mostly reach |z| > 3 against the personal baseline; delays scale with event duration, so gradual drifts are flagged days in.", STATE)
    missed
    return (event_table,)


@app.cell
def _(ROOT, STATE, alerts_val, guard, np, pd, plt, res_val, w_val):
    # Step 13b — what causes the remaining false alerts?
    _a = res_val["alerts"].copy()
    _a["path"] = alerts_val["path"].to_numpy()
    _f_al = _a[~_a["true"]].copy()
    _ev_all = pd.read_csv(ROOT / "data/main/truth_events.csv", parse_dates=["start", "end"])
    _routine = _ev_all[~_ev_all.physiological]
    _wi = w_val.set_index(["person_id", "win_end"]).sort_index()
    _cats = []
    for _r in _f_al.itertuples():
        _rt = _routine[(_routine.person_id == _r.person_id) & (_routine.start <= _r.win_end) & (_r.win_end <= _routine.end)]
        _w = _wi.loc[_r.person_id].loc[_r.win_end - pd.Timedelta("1h"): _r.win_end + pd.Timedelta("15min")]
        _art = _w[["art_contact", "art_motion", "art_stuck", "art_offwrist"]].mean()
        if len(_rt):
            _cats.append("routine disruption (late nights)")
        elif _art.max() >= 0.2:
            _cats.append({"art_contact": "poor band contact", "art_motion": "motion artefact", "art_stuck": "stuck sensor",
                          "art_offwrist": "band off (undetected)"}[_art.idxmax()])
        else:
            _cats.append("normal variation")
    _f_al["cause"] = _cats
    false_causes = _f_al.groupby(["path", "cause"]).size().unstack(0, fill_value=0)
    _pp = _f_al.groupby("person_id").size().sort_values(ascending=False)
    _f, _ax = plt.subplots(1, 2, figsize=(13, 4))
    false_causes.plot.barh(stacked=True, ax=_ax[0]); _ax[0].set_title("Causes of false alerts (validation, truth-labelled)")
    _ax[1].bar(range(len(_pp)), _pp.values); _ax[1].set_xlabel("person (sorted)"); _ax[1].set_ylabel("false alerts in ~4 weeks"); _ax[1].set_title("False alerts per person")
    _top = false_causes.sum(axis=1).sort_values(ascending=False)
    guard.fig(13, "false_alert_causes", _f,
              f"Of {len(_f_al)} false alerts on validation people, the leading causes are "
              + ", ".join(f"{k} ({v})" for k, v in _top.head(3).items())
              + f"; {_pp.head(3).sum()} come from just 3 people, so per-person feedback and band-fit support target most of the remaining burden.", STATE)
    false_causes
    return (false_causes,)


@app.cell
def _(STATE, guard, m_val, np, plt, sc_val):
    # Step 13c — probability calibration of the GRU (window level, validation)
    _f, _ax = plt.subplots(figsize=(6, 5))
    calib = {}
    for _ch in ("hr", "spo2"):
        _p, _y = sc_val[_ch], m_val[f"y_{_ch}"].to_numpy()
        _ok = np.isfinite(_p)
        _bins = np.linspace(0, 1, 11)
        _idx = np.digitize(_p[_ok], _bins) - 1
        _xs = [(_p[_ok][_idx == b].mean(), _y[_ok][_idx == b].mean(), (_idx == b).sum()) for b in range(10) if (_idx == b).sum() > 30]
        _ax.plot([x[0] for x in _xs], [x[1] for x in _xs], "o-", label=_ch)
        calib[_ch] = {"brier": float(np.mean((_p[_ok] - _y[_ok]) ** 2)), "base_rate": float(_y[_ok].mean()), "mean_pred": float(_p[_ok].mean())}
    _ax.plot([0, 1], [0, 1], "k--", lw=0.8); _ax.set_xlabel("predicted probability"); _ax.set_ylabel("observed event rate"); _ax.legend()
    _ax.set_title("GRU calibration (validation windows)")
    guard.fig(13, "gru_calibration", _f,
              f"GRU probabilities are over-confident (mean predicted {calib['spo2']['mean_pred']:.2f} vs observed {calib['spo2']['base_rate']:.2f} for SpO2) "
              "because training used class weighting; this does not affect alerting, which uses thresholds chosen on validation, but scores must not be shown to caregivers as probabilities without recalibration.", STATE)
    calib
    return (calib,)


@app.cell
def _(OUT, ROOT, guard, json, pd):
    # Step 14 — FINAL TEST (touched once). Main-cohort test people + the sealed shifted cohort.
    import pickle
    import final_system as FS
    _model = FS.load_model()
    _split = json.loads((ROOT / "ml_pipeline/split_persons.json").read_text())
    _refA = FS.shared_reference(_split)
    _w_main = pd.read_parquet(OUT / "windows_main.parquet")
    _ppl = _w_main.groupby("person_id").agg(has_event=("y", "max")).reset_index()
    test_people = _ppl[_ppl.person_id.isin(_split["test"])].reset_index(drop=True)
    STASH = {}

    def predict_fn(features):
        people = features.person_id.tolist()
        STASH["main"] = FS.run_system(_w_main[_w_main.person_id.isin(people)], "main", people, _model, _refA)
        _ws = pd.read_parquet(OUT / "windows_shifted.parquet")
        STASH["shifted"] = FS.run_system(_ws, "shifted", _ws.person_id.unique(), _model, _refA)
        with open(OUT / "final_test_stash.pkl", "wb") as fh:
            pickle.dump(STASH, fh)
        det = STASH["main"]["events"].groupby("person_id").detected.max()
        return det.reindex(people).fillna(False).astype(int).to_numpy()

    def system_event_recall(y_true, y_pred):
        """Event-level recall of the frozen system on the test people (computed in the same single run)."""
        assert len(y_true) == len(y_pred)
        return STASH["main"]["system"]["recall"]

    final_score = guard.final_test(predict_fn, test_people, target="has_event", metric_fn=system_event_recall,
                                   state_dir=ROOT / "ml_pipeline", pipeline_md=ROOT / "ml_pipeline/PIPELINE.md")
    test_results = STASH
    {k: {kk: vv for kk, vv in v.items() if kk not in ("events", "alerts")} for k, v in STASH.items()}
    return final_score, test_results


@app.cell
def _(STATE, guard, json, np, plt, res_val, test_results):
    # Step 14 figure: validation vs test vs shifted
    _rows = {"validation (20 people)": res_val["summary"], "test (20 people)": test_results["main"]["system"],
             "shifted stress cohort (40)": test_results["shifted"]["system"]}
    _f, _ax = plt.subplots(1, 3, figsize=(16, 4))
    _n = list(_rows)
    _ax[0].bar(_n, [_rows[k]["recall"] for k in _n], color=["C0", "C2", "C1"]); _ax[0].set_ylim(0, 1); _ax[0].set_title("Event recall (whole system)")
    _ax[1].bar(_n, [_rows[k]["fa_per_person_day"] for k in _n], color=["C0", "C2", "C1"]); _ax[1].axhline(0.10, ls="--", c="k", lw=0.8); _ax[1].set_title("False alerts / person-day")
    _types = ["hypoxemia_sustained", "gradual_spo2_decline", "resting_tachycardia", "bradycardia", "gradual_hr_drift"]
    for _i, (_k, _e) in enumerate([("test", test_results["main"]["events"]), ("shifted", test_results["shifted"]["events"])]):
        _rec = [_e[_e.type == t].detected.mean() if (_e.type == t).any() else np.nan for t in _types]
        _ax[2].bar(np.arange(5) + _i * 0.4, _rec, 0.4, label=_k)
    _ax[2].set_xticks(np.arange(5) + 0.2); _ax[2].set_xticklabels(_types, rotation=20, fontsize=7); _ax[2].legend(); _ax[2].set_title("Recall by event type")
    for _a in _ax[:2]: _a.tick_params(axis="x", rotation=10, labelsize=8)
    _t, _s = test_results["main"]["system"], test_results["shifted"]["system"]
    guard.fig(14, "final_test", _f,
              f"On untouched test people the frozen system detects {_t['detected']}/{_t['n_events']} events ({_t['recall']:.0%}) at {_t['fa_per_person_day']:.3f} false alerts per person-day "
              f"(validation: {res_val['summary']['recall']:.0%} at {res_val['summary']['fa_per_person_day']:.3f}); on the shifted cohort with noisier sensors and smaller events it detects "
              f"{_s['detected']}/{_s['n_events']} ({_s['recall']:.0%}) at {_s['fa_per_person_day']:.3f}.", STATE)
    _dump = {k: {kk: vv for kk, vv in v.items() if kk not in ("events", "alerts")} for k, v in test_results.items()}
    for k, v in test_results.items():
        _e = v["events"]
        _dump[k]["by_type"] = {t: {"n": int((_e.type == t).sum()), "recall": float(_e[_e.type == t].detected.mean()) if (_e.type == t).any() else None,
                                   "median_delay_h": float(_e[(_e.type == t) & _e.detected].delay_h.median()) if ((_e.type == t) & _e.detected).any() else None} for t in _types}
    (STATE / "test_results.json").write_text(json.dumps({"validation": res_val["summary"], **_dump}, indent=2, default=str))
    return


if __name__ == "__main__":
    app.run()

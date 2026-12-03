import marimo

__generated_with = "0.17.0"
app = marimo.App(width="full")


@app.cell
def _():
    import sys, json, time
    from pathlib import Path
    import numpy as np
    import pandas as pd
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    ROOT = Path(__file__).resolve().parent.parent
    sys.path.insert(0, str(ROOT / "ml_pipeline"))
    import guard, prep, models, evaluate as E, safety, simulate_ops as S
    STATE, OUT = ROOT / "ml_pipeline", ROOT / "data" / "processed"
    return E, OUT, ROOT, S, STATE, guard, json, models, np, pd, plt, safety, time


@app.cell
def _(E, OUT, ROOT, json, pd):
    split = json.loads((ROOT / "ml_pipeline/split_persons.json").read_text())
    w_main = pd.read_parquet(OUT / "windows_main.parquet")
    w_extra = pd.read_parquet(OUT / "windows_train_extra.parquet")
    w_train = pd.concat([w_main[w_main.person_id.isin(split["train"])], w_extra], ignore_index=True)
    w_val = w_main[w_main.person_id.isin(split["val"])].copy()
    m_val = E.monitoring_frame(w_val)
    ev_all = E.load_events(["main", "train_extra"], ROOT)
    ev_val = ev_all[ev_all.person_id.isin(split["val"])]
    print(len(w_train), len(m_val), len(ev_val))
    return ev_val, m_val, split, w_main, w_train, w_val


@app.cell
def _(E, STATE, json, pd, time):
    RUNS = []
    def run(name, scores, m, ev, family, config="", persist=1):
        t = time.time()
        r = E.evaluate_detector(m, scores, ev, budget=0.10, persist=persist)
        ci = E.bootstrap_ci(r, m, n=300)
        s = {"model": name, "family": family, "config": config, "persist": persist, **r["summary"],
             "recall_ci": [round(x, 3) for x in ci["recall_ci"]], "fa_pd_ci": [round(x, 3) for x in ci["fa_pd_ci"]],
             "thr_hr": r["thresholds"]["hr"], "thr_spo2": r["thresholds"]["spo2"], "secs": round(time.time() - t, 1)}
        RUNS.append(s)
        pd.DataFrame(RUNS).to_csv(STATE / "runs_val.csv", index=False)
        return r
    return RUNS, run


@app.cell
def _(OUT, ev_val, m_val, models, run, w_main, w_train):
    # Step 9 — baselines (validation people only)
    R = {}
    R["dummy (never alert)"] = run("dummy", models.dummy_scores(m_val), m_val, ev_val, "baseline")
    _A = models.SharedThresholds().fit(w_train)
    R["A shared thresholds"] = run("A_shared", _A.scores(m_val), m_val, ev_val, "baseline")
    R["B personal, no context"] = run("B_personal_nocontext", models.personal_nocontext_scores(w_main, m_val), m_val, ev_val, "baseline")
    import joblib
    _pre = joblib.load(OUT / "pre_linear.joblib")
    _lr = models.PerChannelClassifier(models.make_logreg, pre=_pre).fit(w_train)
    R["Logistic regression"] = run("logreg", _lr.scores(m_val), m_val, ev_val, "baseline")
    return (R,)


@app.cell
def _(R, ev_val, m_val, models, run, w_main):
    # Steps 10-11 — contextual personal baseline + CUSUM: tune k, drift weight, anchor vs adaptive on validation
    _best = None
    for _src in ["anchor", "adapt"]:
        for _k in [0.5, 1.0, 1.5]:
            for _dw in [0.0, 1.0, 2.0]:
                _sc = models.cusum_scores(m_val, k=_k, drift_w=_dw, source=_src)
                _r = run("C_context_cusum", _sc, m_val, ev_val, "personal-statistical", f"src={_src},k={_k},drift_w={_dw}")
                _key = (_r["summary"]["detected"], -_r["summary"]["fa_per_person_day"])
                if _best is None or _key > _best[0]:
                    _best = (_key, f"src={_src},k={_k},drift_w={_dw}", _r, _sc)
    R["C contextual + CUSUM"] = _best[2]
    best_c_cfg, best_c_scores = _best[1], _best[3]
    _iso = models.isoforest_scores(w_main, m_val)
    R["E per-person IsolationForest"] = run("E_isoforest", _iso, m_val, ev_val, "personal-unsupervised")
    best_c_cfg
    return best_c_cfg, best_c_scores


@app.cell
def _(R, ev_val, m_val, models, run, w_train):
    # Steps 10-11 — gradient boosting on personal-deviation features (trained on 360 training people)
    _best = None
    for _lr in [0.05, 0.1]:
        for _leaves in [15, 31]:
            _clf = models.PerChannelClassifier(models.make_hgb(lr=_lr, leaves=_leaves)).fit(w_train)
            _sc = _clf.scores(m_val)
            for _p in [1, 2]:
                _r = run("D_hist_gbm", _sc, m_val, ev_val, "supervised-ML", f"lr={_lr},leaves={_leaves}", persist=_p)
                _key = (_r["summary"]["detected"], -_r["summary"]["fa_per_person_day"])
                if _best is None or _key > _best[0]:
                    _best = (_key, f"lr={_lr},leaves={_leaves},persist={_p}", _r, _sc, _clf, _p)
    R["D gradient boosting"] = _best[2]
    best_d_cfg, best_d_scores, best_d_model = _best[1], _best[3], _best[4]
    best_d_cfg
    return best_d_cfg, best_d_model, best_d_scores


@app.cell
def _(OUT, R, ev_val, m_val, pd, run):
    # Steps 10-11 — deep sequence models (trained by train_dl.py on training people; scored on validation)
    dl_scores = {}
    for _name, _label in [("gru", "G GRU + calibration"), ("transformer_pre", "F Transformer (pretrained) + calibration")]:
        _f = OUT / f"scores_val_{_name}.parquet"
        if not _f.exists():
            continue
        _s = pd.read_parquet(_f)
        _k = pd.MultiIndex.from_frame(m_val[["person_id", "win_end"]])
        _s = _s.set_index(["person_id", "win_end"]).reindex(_k)
        _sc = {"hr": _s.hr.to_numpy(), "spo2": _s.spo2.to_numpy()}
        dl_scores[_label] = _sc
        _best = None
        for _p in [1, 2]:
            _r = run(_name, _sc, m_val, ev_val, "deep-learning", "", persist=_p)
            if _best is None or (_r["summary"]["detected"], -_r["summary"]["fa_per_person_day"]) > _best[0]:
                _best = ((_r["summary"]["detected"], -_r["summary"]["fa_per_person_day"]), _r)
        R[_label] = _best[1]
    list(dl_scores)
    return (dl_scores,)


@app.cell
def _(R, RUNS, pd):
    # Leaderboard at the contract operating point (<= 0.10 false alerts / person-day), validation
    _rows = []
    for _name, _r in R.items():
        _s = _r["summary"]
        _rows.append({"detector": _name, "events detected": f"{_s['detected']}/{_s['n_events']}",
                      "recall": round(_s["recall"], 3), "false alerts / person-day": round(_s["fa_per_person_day"], 3),
                      "precision": round(_s["precision"], 3) if _s["n_alerts"] else None,
                      "median delay (h)": round(_s["median_delay_h"], 2) if _s["median_delay_h"] == _s["median_delay_h"] else None,
                      "duplicates / detected": round(_s["dup_alerts_per_detected"], 2) if _s["dup_alerts_per_detected"] == _s["dup_alerts_per_detected"] else None})
    leaderboard = pd.DataFrame(_rows).sort_values(["recall", "false alerts / person-day"], ascending=[False, True])
    leaderboard
    return (leaderboard,)


@app.cell
def _(E, R, STATE, guard, np, plt):
    # Figure: recall vs false-alert budget for every detector (validation)
    _budgets = [0.02, 0.05, 0.10, 0.15, 0.25, 0.4]
    _f, _ax = plt.subplots(figsize=(9, 5))
    curve_table = {}
    for _name, _r in R.items():
        if _name.startswith("dummy"):
            continue
        _ys = []
        for _b in _budgets:
            _op = E.pick_operating_point(_r["curves"], _b)
            _det = sum(int(_op[c].detected) for c in ("hr", "spo2") if _op[c] is not None)
            _ys.append(_det / max(1, _r["summary"]["n_events"]))
        curve_table[_name] = _ys
        _ax.plot(_budgets, _ys, "o-", label=_name)
    _ax.axvline(0.10, color="k", ls="--", lw=0.8); _ax.set_xlabel("false alerts per person-day allowed"); _ax.set_ylabel("events detected (recall)")
    _ax.set_title("Validation people: recall at each false-alert budget"); _ax.legend(fontsize=8)
    _best = max(curve_table, key=lambda k: curve_table[k][2])
    guard.fig(12, "recall_vs_budget", _f,
              f"At the contract budget of 0.10 false alerts per person-day, {_best} detects {curve_table[_best][2]:.0%} of validation events; "
              f"the shared-threshold baseline detects {curve_table['A shared thresholds'][2]:.0%}. Curves show how much recall each detector buys "
              "with a looser budget. Validation has only ~23 events, so differences of one or two events are within noise.", STATE)
    curve_table
    return (curve_table,)


@app.cell
def _(R, STATE, guard, np, plt):
    # Figure: recall and delay by event type for the main contenders
    _keys = [k for k in R if k.split()[0] in ("A", "B", "C", "D", "F", "G")]
    _types = ["hypoxemia_sustained", "gradual_spo2_decline", "resting_tachycardia", "bradycardia", "gradual_hr_drift"]
    _f, _ax = plt.subplots(1, 2, figsize=(15, 4.5))
    _wd = 0.8 / max(1, len(_keys))
    by_type = {}
    for _i, _k in enumerate(_keys):
        _e = R[_k]["events"]
        _rec = [_e[_e.type == t].detected.mean() if (_e.type == t).any() else np.nan for t in _types]
        _del = [_e[(_e.type == t) & _e.detected].delay_h.median() if ((_e.type == t) & _e.detected).any() else np.nan for t in _types]
        by_type[_k] = {"recall": dict(zip(_types, _rec)), "delay_h": dict(zip(_types, _del)),
                       "n": {t: int((_e.type == t).sum()) for t in _types}}
        _ax[0].bar(np.arange(len(_types)) + _i * _wd, _rec, _wd, label=_k)
        _ax[1].bar(np.arange(len(_types)) + _i * _wd, _del, _wd, label=_k)
    for _a in _ax:
        _a.set_xticks(np.arange(len(_types)) + 0.4); _a.set_xticklabels(_types, rotation=20, fontsize=8)
    _ax[0].set_title("Recall by event type (validation)"); _ax[1].set_title("Median detection delay, hours (log)"); _ax[1].set_yscale("log")
    _ax[0].legend(fontsize=7)
    guard.fig(12, "by_event_type", _f,
              "Sudden events (sustained hypoxaemia, bradycardia) are caught within hours by the personal detectors, while gradual drifts are "
              "caught days in, because the signal only becomes distinguishable from day-to-day variation after several days; event counts per type "
              "are small (2-7), so per-type numbers are indicative only.", STATE)
    by_type
    return (by_type,)


@app.cell
def _(OUT, ROOT, STATE, guard, np, pd, plt, split):
    # Safety layer, tuned on train+val people (step 11): NEWS2 values fixed; only the confirmation
    # strictness is chosen, by the rule "catch at least as many truly severe events as the
    # original rules, then minimise false alerts". Grid produced by the same code (safety_grid_trainval.csv).
    import system_eval as SE
    _ppl = split["train"] + split["val"]
    _persons = pd.read_csv(ROOT / "data/main/persons.csv").set_index("person_id")
    _grid = pd.read_csv(STATE / "safety_grid_trainval.csv")
    _ok = _grid[_grid.v3_severe_caught >= _grid.v1_severe_caught]
    _pick = _ok.sort_values(["v3_false_per_pd", "v3_median_delay_min"]).iloc[0]
    safety_cfg = {"q_min": float(_pick.q_min), "confirm_min": int(_pick.confirm_min), "scale2_policy": True}
    _res, (_v1, _v2, _v3, _clin) = SE.score_config(_ppl, ROOT, OUT, _persons, **safety_cfg)
    _clin.to_csv(OUT / "clinician_reviews_trainval.csv", index=False)
    _v3.to_parquet(OUT / "safety_v3_alerts_trainval.parquet", index=False)
    safety_eval = {"config": safety_cfg, **_res, "grid": _grid.to_dict(orient="records")}
    _f, _ax = plt.subplots(1, 3, figsize=(16, 4))
    _lab = ["NEWS2 rules as-is", "+ streaming confirmation", "+ clinician review"]
    _k = ["v1", "v2", "v3"]
    _ax[0].bar(_lab, [_res[k]["false_per_pd"] for k in _k], color=["C3", "C1", "C2"]); _ax[0].axhline(0.10, ls="--", c="k", lw=0.8)
    _ax[0].set_title("Urgent false alerts / person-day (train+val)")
    _ax[1].bar(_lab, [_res[k]["severe_caught"] for k in _k], color=["C3", "C1", "C2"]); _ax[1].axhline(_res["v1"]["n_severe"], ls="--", c="k", lw=0.8)
    _ax[1].set_title(f"Truly NEWS2-severe events caught (of {_res['v1']['n_severe']})")
    for _a in _ax[:2]: _a.tick_params(axis="x", rotation=15)
    for _q, _g in _grid.groupby("q_min"):
        _ax[2].plot(_g.v3_false_per_pd, _g.v3_severe_caught, "o-", label=f"quality >= {_q:.0f} (10 / 15 min)")
    _ax[2].scatter([_res["v3"]["false_per_pd"]], [_res["v3"]["severe_caught"]], s=150, facecolors="none", edgecolors="k", label="chosen")
    _ax[2].set_xlabel("false alerts / person-day"); _ax[2].set_ylabel("severe events caught"); _ax[2].legend(fontsize=7); _ax[2].set_title("Confirmation strictness trade-off")
    guard.fig(12, "safety_layer_v1_v2", _f,
              f"With NEWS2 thresholds unchanged, streaming confirmation (quality >= {safety_cfg['q_min']:.0f}, {safety_cfg['confirm_min']} min) plus clinician review "
              f"({_res['reviews']} reviews, {_res['reviews_changed']} changed a limit or scale) cuts urgent false alerts from {_res['v1']['false_per_pd']:.2f} to "
              f"{_res['v3']['false_per_pd']:.2f} per person-day while still catching {_res['v3']['severe_caught']} of {_res['v1']['n_severe']} truly severe events "
              f"(original rules: {_res['v1']['severe_caught']}); the price is a median warning time of {_res['v3']['median_delay_min']:.0f} instead of {_res['v1']['median_delay_min']:.0f} minutes.", STATE)
    {k: v for k, v in safety_eval.items() if k != "grid"}
    return safety_cfg, safety_eval


@app.cell
def _(E, OUT, R, STATE, ev_val, guard, m_val, np, pd, plt, safety_eval, split):
    # Whole system on validation people: personal detector (each candidate) + tuned safety layer
    _sa = pd.read_parquet(OUT / "safety_v3_alerts_trainval.parquet")
    _sa = _sa[_sa.person_id.isin(split["val"])].rename(columns={"fired_at": "win_end"})
    _sa["issued_at"] = pd.to_datetime(_sa.available_at); _sa["historical"] = False
    _sa = _sa[["person_id", "win_end", "issued_at", "historical", "channel"]]
    _pd = float(E.person_days(m_val).sum())
    system_eval = {}
    for _name in [k for k in R if k.split()[0] in ("C", "D", "F", "G")]:
        _al = pd.concat([R[_name]["alerts"][["person_id", "win_end", "issued_at", "historical", "channel"]],
                         _sa[_sa.win_end >= _sa.person_id.map(m_val.groupby("person_id").win_end.min())]], ignore_index=True)
        _r = E.match(_al, ev_val, m_val, _pd)
        system_eval[_name] = {**_r["summary"], "personal_only_fa": R[_name]["summary"]["fa_per_person_day"]}
    _f, _ax = plt.subplots(figsize=(9, 4))
    _n = list(system_eval)
    _ax.bar(np.arange(len(_n)) - 0.2, [system_eval[k]["personal_only_fa"] for k in _n], 0.4, label="personal path only")
    _ax.bar(np.arange(len(_n)) + 0.2, [system_eval[k]["fa_per_person_day"] for k in _n], 0.4, label="+ safety layer")
    for _i, _k in enumerate(_n):
        _ax.text(_i + 0.2, system_eval[_k]["fa_per_person_day"], f"recall {system_eval[_k]['recall']:.0%}", ha="center", va="bottom", fontsize=8)
    _ax.axhline(0.10, ls="--", c="k", lw=0.8); _ax.set_xticks(range(len(_n))); _ax.set_xticklabels(_n, fontsize=8, rotation=10)
    _ax.set_ylabel("false alerts / person-day"); _ax.legend(); _ax.set_title("Whole system on validation people (post-calibration)")
    _g = system_eval.get("G GRU + calibration", next(iter(system_eval.values())))
    guard.fig(12, "system_level", _f,
              f"Adding the tuned safety layer to a personal detector raises total false alerts above the 0.10 target "
              f"(GRU: {_g['personal_only_fa']:.3f} -> {_g['fa_per_person_day']:.3f} per person-day) while recall reaches {_g['recall']:.0%}; "
              "the safety layer, not the learned model, is now the main source of false alerts.", STATE)
    system_eval
    return (system_eval,)


@app.cell
def _(E, R, S, STATE, best_c_cfg, best_c_scores, best_d_scores, dl_scores, ev_val, guard, m_val, np, pd, plt):
    # Self-learning: feedback-driven per-person thresholds on the personal path (validation)
    _cands = {"C contextual + CUSUM": best_c_scores, "D gradient boosting": best_d_scores, **dl_scores}
    _best_name = max(_cands, key=lambda k: (R[k]["summary"]["detected"], -R[k]["summary"]["fa_per_person_day"]))
    _sc = _cands[_best_name]
    # start deliberately sensitive (budget 0.25/day) and let feedback quieten it per person
    _op = E.pick_operating_point(R[_best_name]["curves"], 0.25)
    _thr = {c: (float(_op[c].thr) if _op[c] is not None else np.inf) for c in ("hr", "spo2")}
    _cal_end = m_val.groupby("person_id").day.min()
    def _weekly(alerts):
        res = E.match(alerts, ev_val, m_val)
        a = res["alerts"].copy()
        a["mday"] = (a.win_end - a.person_id.map(m_val.groupby("person_id").win_end.min())).dt.total_seconds() / 86400
        a["period"] = np.where(a.mday < 14, "first 2 weeks after calibration", "next 2 weeks")
        pdays = {"first 2 weeks after calibration": 14 * m_val.person_id.nunique(),
                 "next 2 weeks": float(E.person_days(m_val).sum()) - 14 * m_val.person_id.nunique()}
        fa = {k: float((~a[a.period == k]["true"]).sum() / v) for k, v in pdays.items()}
        return fa, res["summary"]
    _out = {}
    for _learn in [False, True]:
        _al = pd.concat([S.feedback_episodes(m_val, _sc[ch], _thr[ch], ch, ev_val, learn=_learn) for ch in ("hr", "spo2") if np.isfinite(_thr[ch])], ignore_index=True)
        _out["with feedback" if _learn else "no feedback"] = _weekly(_al)
    feedback_eval = {"model": _best_name, "start_budget": 0.25, **{k: {"fa_by_period": v[0], "recall": v[1]["recall"], "fa_pd": v[1]["fa_per_person_day"]} for k, v in _out.items()}}
    _f, _ax = plt.subplots(figsize=(8, 4))
    _per = list(_out["no feedback"][0])
    _x = np.arange(len(_per))
    for _i, _k in enumerate(_out):
        _ax.bar(_x + _i * 0.4, [_out[_k][0][p] for p in _per], 0.4, label=f"{_k} (recall {_out[_k][1]['recall']:.0%})")
    _ax.set_xticks(_x + 0.2); _ax.set_xticklabels(_per); _ax.set_ylabel("false alerts / person-day"); _ax.legend(); _ax.set_title(f"Feedback learning on {_best_name} (validation)")
    guard.fig(12, "feedback_learning", _f,
              f"With simulated caregiver feedback (70% answered, 10% wrong), false alerts on {_best_name} go from "
              f"{_out['no feedback'][0][_per[1]]:.3f} to {_out['with feedback'][0][_per[1]]:.3f} per person-day in the later period, with recall "
              f"{_out['no feedback'][1]['recall']:.0%} -> {_out['with feedback'][1]['recall']:.0%}; the system gets quieter for each person as it learns, "
              "starting from a deliberately sensitive setting (0.25/day budget); any confirmed real alert resets that person's threshold.", STATE)
    feedback_eval
    return (feedback_eval,)


@app.cell
def _(R, ROOT, STATE, guard, np, pd, plt, split):
    # Slices for the best personal detector (validation): who does it work worse for?
    _best = max([k for k in R if not k.startswith("dummy")], key=lambda k: (R[k]["summary"]["detected"], -R[k]["summary"]["fa_per_person_day"]))
    _p = pd.read_csv(ROOT / "data/main/persons.csv").set_index("person_id").loc[split["val"]]
    _e, _a = R[_best]["events"], R[_best]["alerts"]
    _contam = pd.read_csv(ROOT / "data/main/truth_events.csv").query("in_calibration").person_id.unique()
    _sl = {"chronic lung": _p.chronic_lung, "beta-blocker": _p.beta_blocker, "low compliance": _p.low_compliance,
           "darker skin (V-VI)": _p.fitzpatrick >= 5, "contaminated calibration": _p.index.isin(_contam)}
    slices = {}
    for _n, _mask in _sl.items():
        _ids = _p.index[np.asarray(_mask, bool)]
        _ei, _eo = _e[_e.person_id.isin(_ids)], _e[~_e.person_id.isin(_ids)]
        slices[_n] = {"people": int(len(_ids)), "events_in": int(len(_ei)), "recall_in": float(_ei.detected.mean()) if len(_ei) else None,
                      "recall_out": float(_eo.detected.mean()) if len(_eo) else None,
                      "false_alerts_in": int((~_a[_a.person_id.isin(_ids)]["true"]).sum())}
    _f, _ax = plt.subplots(figsize=(9, 4))
    _names = list(slices)
    _ax.bar(np.arange(len(_names)) - 0.2, [slices[n]["recall_in"] or 0 for n in _names], 0.4, label="in slice")
    _ax.bar(np.arange(len(_names)) + 0.2, [slices[n]["recall_out"] or 0 for n in _names], 0.4, label="everyone else")
    _ax.set_xticks(range(len(_names))); _ax.set_xticklabels([f"{n}\n(n events={slices[n]['events_in']})" for n in _names], fontsize=8)
    _ax.set_ylabel("recall"); _ax.legend(); _ax.set_title(f"Slices, {_best} (validation)")
    guard.fig(13, "slices_preview", _f,
              f"Recall for {_best} inside vs outside each subgroup on validation people; with 20 validation people several slices hold only 0-3 events, "
              "so this is a preview to direct error analysis at step 13, not evidence of equal performance.", STATE)
    slices
    return (slices,)


@app.cell
def _(STATE, best_c_cfg, best_d_cfg, by_type, curve_table, feedback_eval, json, leaderboard, safety_cfg, safety_eval, slices, system_eval):
    (STATE / "model_summary.json").write_text(json.dumps({
        "leaderboard": leaderboard.to_dict(orient="records"), "best_c": best_c_cfg, "best_d": best_d_cfg,
        "curves": curve_table, "by_type": by_type, "safety": safety_eval, "safety_cfg": safety_cfg, "system": system_eval, "feedback": feedback_eval, "slices": slices},
        indent=2, default=str))
    return


if __name__ == "__main__":
    app.run()

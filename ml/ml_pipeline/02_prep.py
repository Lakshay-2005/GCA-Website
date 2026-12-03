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
    import guard, prep, safety
    STATE = ROOT / "ml_pipeline"
    OUT = ROOT / "data" / "processed"
    OUT.mkdir(parents=True, exist_ok=True)
    return OUT, ROOT, STATE, guard, json, np, pd, plt, prep, safety


@app.cell
def _(OUT, ROOT, json, np, pd, prep, safety):
    # Steps 4-5 for every person in both cohorts: clean -> context -> 15-min windows ->
    # sensor health -> personal calibration features; fixed safety rules on the minute stream.
    # Truth is joined ONLY as evaluation labels, after all device-side processing.
    def run_cohort(name):
        d = ROOT / "data" / name
        if (OUT / f"windows_{name}.parquet").exists() and (OUT / f"cleaning_report_{name}.csv").exists():
            return pd.read_parquet(OUT / f"windows_{name}.parquet"), pd.read_csv(OUT / f"cleaning_report_{name}.csv")
        dev = pd.read_parquet(d / "device_input.parquet")
        truth = pd.read_parquet(d / "truth_minute.parquet", columns=["person_id", "ts", "event_idx", "state", "artefact", "worn"])
        ev = pd.read_csv(d / "truth_events.csv")
        persons = pd.read_csv(d / "persons.csv").set_index("person_id")
        phys = ev[ev.physiological].set_index(["person_id", "event_idx"])
        W, SA, SN, REP = [], [], [], []
        for pid, dp in dev.groupby("person_id", sort=True):
            sc = int(persons.spo2_scale[pid])
            m, w, pb, rep = prep.process_person(dp, pid, sc)
            SA.append(safety.safety_alerts(m, pid, sc))
            SN.append(prep.sensor_notifications(w))
            # evaluation labels (truth), aligned to windows
            t = truth[truth.person_id == pid].copy()
            key = list(zip(t.person_id, t.event_idx))
            t["phys"] = [k in phys.index for k in key]
            t["etype"] = [phys.type.get(k, "") if k in phys.index else "" for k in key]
            t["eid"] = np.where(t.phys, t.person_id + "-E" + t.event_idx.astype(str), "")
            grp = pd.Grouper(key="ts", freq=prep.WIN, label="right", closed="left")
            lab = t.groupby(grp).agg(
                y_event=("phys", "mean"), event_id=("eid", "max"), event_type=("etype", "max"),
                true_sleep=("state", lambda s: (s == "sleep").mean()),
                true_active=("state", lambda s: s.isin(["light", "walk"]).mean()),
                art_contact=("artefact", lambda s: (s == "poor_contact").mean()),
                art_stuck=("artefact", lambda s: (s == "stuck").mean()),
                art_offwrist=("artefact", lambda s: (s == "off_wrist").mean()),
                art_motion=("artefact", lambda s: (s == "motion").mean()),
            ).rename_axis("win_end").reset_index()
            w = w.merge(lab, on="win_end", how="left")
            w["y"] = (w.y_event >= 0.5).astype("int8")
            W.append(w); REP.append(rep)
        W = pd.concat(W, ignore_index=True)
        W.to_parquet(OUT / f"windows_{name}.parquet", index=False)
        pd.concat(SA, ignore_index=True).to_parquet(OUT / f"safety_alerts_{name}.parquet", index=False)
        pd.concat(SN, ignore_index=True).to_parquet(OUT / f"sensor_notes_{name}.parquet", index=False)
        R = pd.DataFrame(REP)
        R.to_csv(OUT / f"cleaning_report_{name}.csv", index=False)
        return W, R

    win_main, rep_main = run_cohort("main")
    _ = run_cohort("shifted")      # processed with identical code, then sealed until step 14
    print(win_main.shape)
    return rep_main, win_main


@app.cell
def _(STATE, guard, plt, rep_main):
    # Step 4 figure: what each cleaning rule did (main cohort)
    _r = rep_main.sum(numeric_only=True)
    _f, _ax = plt.subplots(1, 2, figsize=(13, 4))
    _rm = {"duplicates": _r.duplicates_removed, "off-wrist (band flag)": _r.off_wrist_rows,
           "stuck sensor": _r.stuck_rows, "suspected undetected removal": _r.suspect_offwrist_rows,
           "late >30 min (kept, flagged)": _r.late_rows_over_30min}
    _ax[0].barh(list(_rm), list(_rm.values())); _ax[0].set_title("Rows affected per cleaning rule"); _ax[0].set_xscale("log")
    _ax[1].bar(["HR before", "HR after", "SpO₂ before", "SpO₂ after"],
               [_r.hr_valid_before, _r.hr_valid_after, _r.spo2_valid_before, _r.spo2_valid_after], color=["C0", "C0", "C1", "C1"])
    _ax[1].set_title("Valid readings before / after quality gating")
    cleaning_summary = {k: int(v) for k, v in _r.items()}
    guard.fig(4, "cleaning_counts", _f,
              f"Cleaning removed {_r.duplicates_removed:,.0f} duplicates, blanked {_r.stuck_rows:,.0f} stuck-sensor minutes and "
              f"{_r.suspect_offwrist_rows:,.0f} suspected undetected-removal minutes, and kept "
              f"{_r.hr_valid_after / _r.hr_valid_before:.0%} of HR but only {_r.spo2_valid_after / _r.spo2_valid_before:.0%} of SpO2 "
              "readings after quality and motion gating; nothing is deleted, invalid readings are blanked and flagged.", STATE)
    cleaning_summary
    return (cleaning_summary,)


@app.cell
def _(STATE, guard, json, win_main):
    # Step 6: split by PERSON (one row per person; no datetime column so guard does a group split).
    _ppl = win_main.groupby("person_id").agg(has_event=("y", "max")).reset_index()
    train_p, val_p, test_p = guard.split(_ppl, target="has_event", group_col="person_id",
                                         test_size=0.2, val_size=0.2, seed=11, state_dir=STATE)
    split_ids = {"train": sorted(train_p.person_id), "val": sorted(val_p.person_id), "test": sorted(test_p.person_id)}
    (STATE / "split_persons.json").write_text(json.dumps(split_ids, indent=1))
    {k: len(v) for k, v in split_ids.items()}
    return split_ids, test_p


@app.cell
def _(ROOT, STATE, guard, np, pd, plt, split_ids):
    # Step 6 figure: event mix per split (counts only)
    _ev = pd.read_csv(ROOT / "data/main/truth_events.csv")
    _ev["split"] = _ev.person_id.map({p: s for s, ids in split_ids.items() for p in ids})
    _c = _ev.groupby(["type", "split"]).size().unstack(fill_value=0)[["train", "val", "test"]]
    _f, _ax = plt.subplots(figsize=(8, 4)); _c.plot.barh(ax=_ax); _ax.set_title("Injected events per split (people never shared)")
    guard.fig(6, "split_event_mix", _f,
              f"People are split {len(split_ids['train'])}/{len(split_ids['val'])}/{len(split_ids['test'])} into train/validation/test with no person in two splits; "
              "every event type appears in each split, and each person's own days stay in time order (calibration first).", STATE)
    return


@app.cell
def _(STATE, guard, np, pd, plt, split_ids, win_main):
    # Step 5 QC on TRAIN people only: does the movement context match the true state?
    _w = win_main[win_main.person_id.isin(split_ids["train"]) & (win_main.ctx != "none")]
    _keys = ["night_still", "day_still", "rest", "active", "mixed"]
    _truth = np.select([_w.true_sleep >= 0.5, _w.true_active >= 0.5], ["asleep", "active"], "awake still/rest")
    _ct = pd.crosstab(pd.Categorical(_w.ctx_key, _keys), pd.Categorical(_truth, ["asleep", "awake still/rest", "active"]), normalize="index")
    _f, _ax = plt.subplots(figsize=(7, 4))
    _im = _ax.imshow(_ct.to_numpy(), cmap="Blues", vmin=0, vmax=1)
    _ax.set_xticks(range(3)); _ax.set_xticklabels(_ct.columns, rotation=20, ha="right"); _ax.set_yticks(range(len(_ct))); _ax.set_yticklabels(_ct.index)
    for (i, j), v in np.ndenumerate(_ct.to_numpy()):
        _ax.text(j, i, f"{v:.2f}", ha="center", va="center", fontsize=8)
    _ax.set_title("Estimated context (rows) vs true state (train people)")
    context_qc = {"night_still_is_asleep": float(_ct.loc["night_still", "asleep"]),
                  "day_still_is_asleep": float(_ct.loc["day_still", "asleep"]),
                  "active_is_active": float(_ct.loc["active", "active"])}
    guard.fig(5, "context_vs_truth", _f,
              f"'Night still' windows are truly asleep {context_qc['night_still_is_asleep']:.0%} of the time, so they are a usable sleep proxy, "
              f"while {1 - context_qc['night_still_is_asleep']:.0%} are awake-but-still (the 'lies still while awake' case); "
              f"'active' is truly active {context_qc['active_is_active']:.0%} of the time. Context is good enough to compare like with like, not to diagnose sleep.", STATE)
    context_qc
    return (context_qc,)


@app.cell
def _(ROOT, STATE, guard, np, pd, plt, split_ids, win_main):
    # Step 5 QC: sensor-problem detection vs injected artefacts (train people only)
    _w = win_main[win_main.person_id.isin(split_ids["train"])]
    _cases = {"poor contact": _w.art_contact >= 0.5, "stuck sensor": _w.art_stuck >= 0.5,
              "off wrist": _w.art_offwrist >= 0.5,
              "clean": (_w.art_contact + _w.art_stuck + _w.art_offwrist + _w.art_motion) < 0.05}
    _flag = _w.sensor_status != "ok"
    _rates = {k: float(_flag[v].mean()) for k, v in _cases.items()}
    _notes = pd.read_parquet(ROOT / "data/processed/sensor_notes_main.parquet")
    _notes = _notes[_notes.person_id.isin(split_ids["train"])]
    _days = _w.groupby("person_id").day.nunique().sum()
    _f, _ax = plt.subplots(1, 2, figsize=(12, 4))
    _ax[0].bar(list(_rates), list(_rates.values())); _ax[0].set_ylim(0, 1); _ax[0].set_title("Share of windows flagged as sensor problem")
    _per = (_notes.groupby("kind").size() / _days)
    _ax[1].bar(_per.index, _per.values); _ax[1].set_title("User notifications per person-day (train)")
    sensor_qc = {**{f"flag_rate_{k}": v for k, v in _rates.items()}, **{f"notes_per_day_{k}": float(v) for k, v in _per.items()}}
    guard.fig(5, "sensor_health_vs_truth", _f,
              f"The sensor-health check flags {_rates['off wrist']:.0%} of off-wrist windows, {_rates['stuck sensor']:.0%} of stuck-sensor windows and "
              f"{_rates['poor contact']:.0%} of poor-contact windows, while flagging {_rates['clean']:.1%} of clean ones. Poor contact is the hard case "
              "because the band's quality score only partly drops, so 'check your band fit' notifications need tuning at step 11.", STATE)
    sensor_qc
    return (sensor_qc,)


@app.cell
def _(ROOT, STATE, guard, np, pd, plt, split_ids, win_main):
    # Fixed safety-rule burden on TRAIN people: how often do NEWS2-aligned rules fire outside true events?
    _sa = pd.read_parquet(ROOT / "data/processed/safety_alerts_main.parquet")
    _sa = _sa[_sa.person_id.isin(split_ids["train"])]
    _ev = pd.read_csv(ROOT / "data/main/truth_events.csv", parse_dates=["start", "end"])
    _ev = _ev[_ev.physiological]
    def _in_event(r):
        e = _ev[_ev.person_id == r.person_id]
        return bool(((e.start <= r.fired_at) & (r.fired_at <= e.end + pd.Timedelta("2h"))).any())
    _sa["during_event"] = [_in_event(r) for r in _sa.itertuples()]
    _days = win_main[win_main.person_id.isin(split_ids["train"])].groupby("person_id").day.nunique()
    _u = _sa[_sa.tier == "urgent"]
    _per_person = (_u[~_u.during_event].groupby("person_id").size() / _days).reindex(_days.index, fill_value=0)
    _persons = pd.read_csv(ROOT / "data/main/persons.csv").set_index("person_id")
    _f, _ax = plt.subplots(1, 2, figsize=(13, 4))
    _ax[0].hist(_per_person, bins=30); _ax[0].set_xlabel("urgent safety alerts outside events, per day"); _ax[0].set_title("Fixed-rule false alerts per person (train)")
    _by_rule = _u.groupby(["rule", "during_event"]).size().unstack(fill_value=0)
    _by_rule.plot.barh(ax=_ax[1], stacked=True); _ax[1].set_title("Urgent alerts by rule: inside vs outside a true event")
    _worst = _per_person.sort_values(ascending=False).head(8)
    safety_burden = {
        "urgent_false_per_person_day_mean": float(_per_person.mean()),
        "urgent_false_per_person_day_median": float(_per_person.median()),
        "people_over_0p1_per_day": int((_per_person > 0.1).sum()), "n_train_people": int(len(_per_person)),
        "share_of_false_from_top10pct": float(_per_person.sort_values(ascending=False).head(max(1, len(_per_person) // 10)).sum() / max(_per_person.sum(), 1e-9)),
        "worst": {p: {"per_day": round(float(v), 2), "beta_blocker": bool(_persons.beta_blocker[p]),
                      "chronic_lung": bool(_persons.chronic_lung[p]), "band_spo2_bias": round(float(_persons.spo2_bias[p]), 1)}
                  for p, v in _worst.items()},
        "by_rule": _by_rule.to_dict(),
    }
    guard.fig(5, "safety_rule_burden", _f,
              f"NEWS2-aligned fixed rules raise {safety_burden['urgent_false_per_person_day_mean']:.2f} urgent alerts per person-day outside true events on average, "
              f"but the median person gets {safety_burden['urgent_false_per_person_day_median']:.2f}: {safety_burden['people_over_0p1_per_day']} of "
              f"{safety_burden['n_train_people']} people exceed 0.1/day, driven by bands that read low and naturally slow sleeping pulses. "
              "Fixed population thresholds on a continuous wrist stream need a clinician-review path for these people.", STATE)
    safety_burden
    return (safety_burden,)


@app.cell
def _(STATE, guard, np, plt, split_ids, win_main):
    # Step 7 figure: anchored vs adaptive baseline on a slow drift (train person)
    _w = win_main[win_main.person_id.isin(split_ids["train"])]
    _cand = _w[(_w.event_type == "gradual_hr_drift") & ~_w.in_calibration].person_id.unique()
    _contam = _w[(_w.y == 1) & _w.in_calibration].person_id.unique()
    _cand = [c for c in _cand if c not in set(_contam)] or list(_cand)
    _pid = _cand[0] if len(_cand) else _w.person_id.iloc[0]
    _p = _w[_w.person_id == _pid]
    _daily = _p.groupby("day").agg(hr=("hr_med", "median"), base=("hr_base_anchor", "median"),
                                   off=("hr_offset_adapt", "median"), ev=("y", "max"),
                                   za=("hr_z_anchor", "median"), zd=("hr_z_adapt", "median"))
    _f, _ax = plt.subplots(2, 1, figsize=(12, 6), sharex=True)
    _ax[0].plot(_daily.index, _daily.hr, "o-", label="daily median HR")
    _ax[0].plot(_daily.index, _daily.base, "k--", label="frozen anchor (calibration)")
    _ax[0].plot(_daily.index, _daily.base + _daily.off, "g-", label="adaptive baseline")
    _ax[0].axvspan(-0.5, _p.cal_end_day.iloc[0] - 0.5, color="grey", alpha=0.15, label="calibration")
    _evd = _daily.index[_daily.ev > 0]
    if len(_evd): _ax[0].axvspan(_evd.min(), _evd.max(), color="red", alpha=0.1, label="true drift event")
    _ax[0].legend(fontsize=8); _ax[0].set_ylabel("bpm")
    _ax[1].plot(_daily.index, _daily.za, label="z vs anchor"); _ax[1].plot(_daily.index, _daily.zd, label="z vs adaptive")
    _ax[1].axhline(0, c="k", lw=0.5); _ax[1].legend(fontsize=8); _ax[1].set_xlabel("day")
    _gap = float((_daily.za - _daily.zd)[_daily.ev > 0].max()) if len(_evd) else 0.0
    guard.fig(7, "anchor_vs_adaptive", _f,
              f"For {_pid}, a slow HR drift is partly followed by the adaptive baseline, but the frozen calibration anchor keeps it visible "
              f"(z vs anchor exceeds z vs adaptive by up to {_gap:.1f}); the adaptive baseline's capped step and outlier exclusion slow the absorption, "
              "which is why the detector receives both.", STATE)
    return


@app.cell
def _(STATE, guard, np, plt, prep, split_ids, win_main):
    # Step 7 figures: feature separation (train, post-calibration) + calibration extension
    _w = win_main[win_main.person_id.isin(split_ids["train"]) & ~win_main.in_calibration]
    _feats = ["spo2_z_anchor", "spo2_z_1h", "hr_z_anchor", "hr_z_4h", "hr_drift_3d", "spo2_drift_3d", "spo2_med", "hr_med"]
    _f, _ax = plt.subplots(2, 4, figsize=(15, 6))
    for _a, _c in zip(_ax.ravel(), _feats):
        _lo, _hi = np.nanpercentile(_w[_c], [0.5, 99.5])
        _bins = np.linspace(_lo, _hi, 50)
        _a.hist(_w.loc[_w.y == 0, _c].dropna(), bins=_bins, density=True, alpha=0.6, label="no event")
        _a.hist(_w.loc[_w.y == 1, _c].dropna(), bins=_bins, density=True, alpha=0.6, label="event")
        _a.set_title(_c, fontsize=9)
    _ax[0, 0].legend(fontsize=7)
    _sep = {c: float(abs(_w.loc[_w.y == 1, c].median() - _w.loc[_w.y == 0, c].median()) /
                     (_w[c].quantile(0.75) - _w[c].quantile(0.25) + 1e-9)) for c in _feats}
    guard.fig(7, "feature_separation", _f,
              f"Personal deviation features separate event windows from normal ones far better than raw values: "
              f"spo2_z_1h separation {_sep['spo2_z_1h']:.1f} IQRs vs raw spo2_med {_sep['spo2_med']:.1f}, "
              f"hr_z_4h {_sep['hr_z_4h']:.1f} vs raw hr_med {_sep['hr_med']:.1f}. That is the measurable payoff of the 14-day personal baseline.", STATE)
    _cal = win_main.groupby("person_id").cal_end_day.first()
    _f2, _a2 = plt.subplots(figsize=(6, 3.5)); _a2.hist(_cal, bins=range(14, 30)); _a2.set_xlabel("calibration end day"); _a2.set_title("Calibration length per person (all main)")
    calib_stats = {"extended": int((_cal > 14).sum()), "max": int(_cal.max()), "sep": _sep}
    guard.fig(7, "calibration_length", _f2,
              f"{calib_stats['extended']} of {len(_cal)} people needed calibration extended beyond 14 days (up to day {calib_stats['max']}) because band removal left too little usable still/rest data; "
              "daytime removal is tolerated, only usable windows count.", STATE)
    calib_stats
    return (calib_stats,)


@app.cell
def _(OUT, STATE, guard, np, plt, prep, split_ids, win_main):
    # Step 8: preprocessing objects fit on TRAIN people, post-calibration windows only.
    import joblib
    from sklearn.pipeline import Pipeline
    from sklearn.impute import SimpleImputer
    from sklearn.preprocessing import StandardScaler
    _tr = win_main[win_main.person_id.isin(split_ids["train"]) & ~win_main.in_calibration & (win_main.ctx != "none")]
    pre_linear = Pipeline([("impute", SimpleImputer(strategy="median", add_indicator=True)), ("scale", StandardScaler())])
    pre_linear.fit(_tr[prep.FEATURES])
    joblib.dump(pre_linear, OUT / "pre_linear.joblib")
    _va = win_main[win_main.person_id.isin(split_ids["val"]) & ~win_main.in_calibration & (win_main.ctx != "none")]
    _Xt, _Xv = pre_linear.transform(_tr[prep.FEATURES]), pre_linear.transform(_va[prep.FEATURES])
    _f, _ax = plt.subplots(figsize=(10, 3.5))
    _ax.boxplot([_Xt[:, :len(prep.FEATURES)][:, i] for i in range(0, len(prep.FEATURES), 3)], showfliers=False)
    _ax.set_xticklabels(prep.FEATURES[::3], rotation=60, fontsize=7); _ax.set_title("Scaled features (train): every feature centred ~0, unit spread")
    preproc = {"n_features_in": len(prep.FEATURES), "n_features_out": int(_Xt.shape[1]),
               "train_windows": int(len(_tr)), "val_windows": int(len(_va)),
               "val_mean_abs_center": float(np.abs(np.nanmean(_Xv, 0)).mean())}
    guard.fig(8, "scaled_features", _f,
              f"Imputer and scaler are fit on {preproc['train_windows']:,} post-calibration train windows only and wrapped in one pipeline object; "
              f"applied to validation the features stay near centre (mean |mean| {preproc['val_mean_abs_center']:.2f}), so train and inference use identical transforms.", STATE)
    preproc
    return (preproc,)


@app.cell
def _(STATE, calib_stats, cleaning_summary, context_qc, json, preproc, safety_burden, sensor_qc):
    (STATE / "prep_summary.json").write_text(json.dumps(
        {"cleaning": cleaning_summary, "context": context_qc, "sensor": sensor_qc, "safety_burden": safety_burden,
         "calibration": calib_stats, "preproc": preproc}, indent=2, default=str))
    return


if __name__ == "__main__":
    app.run()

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
    import guard
    STATE = ROOT / "ml_pipeline"
    DATA = ROOT / "data" / "main"
    return DATA, STATE, guard, json, np, pd, plt


@app.cell
def _(DATA, pd):
    # Step 1 — load raw data read-only. Device input is what the detector will see;
    # truth files are evaluation-only and are joined here ONLY to describe the data.
    dev = pd.read_parquet(DATA / "device_input.parquet")
    truth = pd.read_parquet(DATA / "truth_minute.parquet")
    events = pd.read_csv(DATA / "truth_events.csv", parse_dates=["start", "full_effect", "end"])
    arts = pd.read_csv(DATA / "truth_artefacts.csv", parse_dates=["start", "end"])
    persons = pd.read_csv(DATA / "persons.csv")
    print(dev.shape, truth.shape, events.shape, arts.shape, persons.shape)
    return arts, dev, events, persons, truth


@app.cell
def _(dev, np, pd, truth):
    # Raw device-stream facts
    _n_expected = len(truth)
    _dups = dev.duplicated(["person_id", "ts"]).sum()
    _delay = (dev.received_at - dev.ts).dt.total_seconds() / 60
    raw_facts = {
        "device_rows": len(dev),
        "expected_rows_if_perfect": _n_expected,
        "delivered_unique_frac": round(float(truth.delivered.mean()), 4),
        "duplicate_rows": int(_dups),
        "hr_missing_frac": round(float(dev.hr.isna().mean()), 4),
        "spo2_missing_frac": round(float(dev.spo2.isna().mean()), 4),
        "off_wrist_flag_frac": round(float(dev.off_wrist_flag.mean()), 4),
        "upload_delay_min_median": round(float(_delay.median()), 2),
        "upload_delay_over_30min_frac": round(float((_delay > 30).mean()), 4),
        "out_of_order_rows": int((dev.groupby("person_id").ts.diff().dt.total_seconds() < 0).sum()),
        "hr_range": [float(dev.hr.min()), float(dev.hr.max())],
        "spo2_range": [float(dev.spo2.min()), float(dev.spo2.max())],
    }
    raw_facts
    return (raw_facts,)


@app.cell
def _(dev, events, np, pd, truth):
    # Hourly person-level table used for profiling/EDA (prediction-unit candidate).
    _d = dev.drop_duplicates(["person_id", "ts"]).copy()
    _d["hour"] = _d.ts.dt.floor("h")
    _d["late"] = (_d.received_at - _d.ts) > pd.Timedelta("30min")
    hourly = _d.groupby(["person_id", "hour"]).agg(
        n_rows=("hr", "size"), hr_median=("hr", "median"), hr_p90=("hr", lambda s: s.quantile(0.9)),
        spo2_median=("spo2", "median"), spo2_min=("spo2", "min"), accel_mean=("accel_mag", "mean"),
        quality_mean=("quality", "mean"), offwrist_frac=("off_wrist_flag", "mean"),
        hr_missing=("hr", lambda s: s.isna().mean()), late_frac=("late", "mean"),
    ).reset_index()
    _t = truth[["person_id", "ts", "event_idx"]].copy()
    _phys = events[events.physiological][["person_id", "event_idx"]].assign(phys=True)
    _t = _t.merge(_phys, on=["person_id", "event_idx"], how="left")
    _t["in_event"] = _t.phys.fillna(False).astype(bool)
    _t["hour"] = _t.ts.dt.floor("h")
    _lab = _t.groupby(["person_id", "hour"]).in_event.mean().rename("event_frac").reset_index()
    hourly = hourly.merge(_lab, on=["person_id", "hour"], how="left")
    hourly["event_active"] = (hourly.event_frac >= 0.5).astype(int)   # evaluation label only
    _start = hourly.groupby("person_id").hour.transform("min")
    hourly["day_index"] = ((hourly.hour - _start).dt.total_seconds() // 86400).astype(int)
    hourly = hourly.drop(columns="event_frac")
    print(hourly.shape)
    return (hourly,)


@app.cell
def _(STATE, guard, hourly):
    profile = guard.profile(hourly, target="event_active", time_col="hour", group_col="person_id",
                            state_dir=STATE)
    {k: profile[k] for k in ["shape", "target", "duplicates", "leakage_suspects", "traits"]}
    return (profile,)


@app.cell
def _(STATE, guard, hourly):
    eda_paths = guard.eda_figures(hourly.drop(columns=["person_id"]), target="event_active",
                                  time_col="hour", state_dir=STATE)
    eda_paths
    return


@app.cell
def _(STATE, events, guard, np, pd, persons, plt, truth):
    # Custom figure 1: one person, three days — truth vs what the band reports
    _pid = events[events.type == "hypoxemia_sustained"].person_id.iloc[0]
    _ev = events[(events.person_id == _pid) & (events.type == "hypoxemia_sustained")].iloc[0]
    _t0 = _ev.start.floor("D") - pd.Timedelta("1D")
    _w = truth[(truth.person_id == _pid) & truth.ts.between(_t0, _t0 + pd.Timedelta("3D"))]
    import pandas as _pd
    _dev = _pd.read_parquet(STATE.parent / "data/main/device_input.parquet",
                            filters=[("person_id", "==", _pid)]).drop_duplicates(["person_id", "ts"])
    _dw = _dev[_dev.ts.between(_t0, _t0 + _pd.Timedelta("3D"))]
    _f, _ax = plt.subplots(3, 1, figsize=(14, 8), sharex=True)
    _ax[0].plot(_dw.ts, _dw.hr, ".", ms=1.5, alpha=0.5, label="band HR")
    _ax[0].plot(_w.ts, _w.true_hr, lw=0.8, color="k", label="true HR")
    _ax[0].set_ylabel("HR (bpm)"); _ax[0].legend(loc="upper right")
    _ax[1].plot(_dw.ts, _dw.spo2, ".", ms=1.5, alpha=0.5, label="band SpO₂")
    _ax[1].plot(_w.ts, _w.true_spo2, lw=0.8, color="k", label="true SpO₂")
    _ax[1].set_ylabel("SpO₂ (%)"); _ax[1].set_ylim(70, 101); _ax[1].legend(loc="lower right")
    for _a in _ax[:2]:
        _a.axvspan(_ev.start, _ev.end, color="red", alpha=0.12)
    _codes = _w.state.cat.codes
    _ax[2].plot(_w.ts, _codes, drawstyle="steps-post", lw=0.8)
    _ax[2].set_yticks(range(5)); _ax[2].set_yticklabels(list(_w.state.cat.categories))
    _art = _w.artefact != "none"
    _ax[2].plot(_w.ts[_art], np.full(_art.sum(), -0.6), "|", color="orange", ms=6, label="artefact (truth)")
    _ax[2].legend(loc="upper right")
    _f.suptitle(f"{_pid}: 3 days around a sustained hypoxaemia event (red)")
    guard.fig(2, "example_person_trace", _f,
              f"Person {_pid}: band readings (dots) scatter around the true signal (black); artefacts (orange) "
              "create isolated low SpO2 and HR spikes, while the true event (red) is a sustained drop. "
              "This is why the detector must require persistence and quality, not single readings.", STATE)
    return


@app.cell
def _(STATE, guard, np, persons, plt, truth):
    # Custom figure 2: between-person spread of 'normal' — the case for personalisation
    _clean = truth[(truth.event_idx < 0) & truth.worn]
    _night = _clean[_clean.state == "sleep"].groupby("person_id").true_hr.median()
    _rest = _clean[_clean.state == "rest"].groupby("person_id").true_hr.median()
    _sp = _clean[_clean.state.isin(["rest", "sleep"])].groupby("person_id").true_spo2.median()
    _lung = persons.set_index("person_id").chronic_lung.reindex(_sp.index)
    _f, _ax = plt.subplots(1, 3, figsize=(14, 4))
    _ax[0].hist(_rest, bins=20); _ax[0].set_title("Median resting HR per person (no event)")
    _ax[1].hist(_night, bins=20); _ax[1].set_title("Median sleeping HR per person")
    _ax[2].hist([_sp[~_lung], _sp[_lung]], bins=20, stacked=True, label=["no lung disease", "chronic lung"])
    _ax[2].axvline(92, color="r", ls="--", label="shared 92% line"); _ax[2].legend(); _ax[2].set_title("Median resting SpO₂ per person")
    _below = int((_sp < 92).sum())
    guard.fig(2, "between_person_normal", _f,
              f"Normal resting HR ranges {_rest.min():.0f}–{_rest.max():.0f} bpm across people and normal SpO2 "
              f"{_sp.min():.1f}–{_sp.max():.1f}%; {_below} people sit below a shared 92% line while healthy-for-them. "
              "A single shared threshold either misses changes in high-baseline people or alarms constantly in "
              "low-baseline people, which is the core reason for a personal baseline.", STATE)
    return


@app.cell
def _(STATE, dev, guard, np, plt, truth):
    # Custom figure 3: measurement error by artefact type (needs truth to show)
    _m = truth[truth.delivered][["person_id", "ts", "true_spo2", "true_hr", "artefact"]].merge(
        dev.drop_duplicates(["person_id", "ts"])[["person_id", "ts", "spo2", "hr", "quality"]], on=["person_id", "ts"])
    _m["sp_err"] = _m.spo2 - _m.true_spo2
    _m["hr_err"] = _m.hr - _m.true_hr
    _kinds = ["none", "motion", "poor_contact", "stuck", "off_wrist"]
    def _samp(col, k):
        _v = _m.loc[_m.artefact == k, col].dropna()
        return _v.sample(min(20000, len(_v)), random_state=0) if len(_v) else _v
    _f, _ax = plt.subplots(1, 3, figsize=(15, 4))
    _ax[0].boxplot([_samp("sp_err", k) for k in _kinds],
                   tick_labels=_kinds, showfliers=False); _ax[0].set_title("Band SpO₂ − true SpO₂"); _ax[0].axhline(0, c="k", lw=0.5)
    _ax[1].boxplot([_samp("hr_err", k) for k in _kinds],
                   tick_labels=_kinds, showfliers=False); _ax[1].set_title("Band HR − true HR"); _ax[1].axhline(0, c="k", lw=0.5)
    _ax[2].boxplot([_samp("quality", k) for k in _kinds],
                   tick_labels=_kinds, showfliers=False); _ax[2].set_title("Band quality score")
    for _a in _ax: _a.tick_params(axis="x", rotation=30)
    _pc = _m[_m.artefact == "poor_contact"]
    artefact_stats = {
        "poor_contact_median_spo2_err": float(_pc.sp_err.median()),
        "quality_median_clean": float(_m.loc[_m.artefact == "none", "quality"].median()),
        "quality_median_contact": float(_pc.quality.median()),
        "spurious_low_spo2_minutes_from_artefacts": int(((_m.spo2 <= 90) & (_m.true_spo2 > 92)).sum()),
        "true_low_spo2_minutes": int((_m.true_spo2 <= 90).sum()),
    }
    guard.fig(2, "artefact_error", _f,
              f"Poor contact reads SpO2 about {-artefact_stats['poor_contact_median_spo2_err']:.0f} points too low and motion distorts HR, "
              f"but the band's quality score only partly separates them (median {artefact_stats['quality_median_contact']:.0f} vs "
              f"{artefact_stats['quality_median_clean']:.0f} when clean). There are {artefact_stats['spurious_low_spo2_minutes_from_artefacts']:,} "
              f"spurious <=90% minutes versus {artefact_stats['true_low_spo2_minutes']:,} truly low ones, so quality handling decides the false-alert rate.", STATE)
    artefact_stats
    return (artefact_stats,)


@app.cell
def _(STATE, dev, guard, np, pd, plt):
    # Custom figure 4: usable data coverage during calibration + upload delays
    _d = dev.drop_duplicates(["person_id", "ts"])
    _start = _d.groupby("person_id").ts.transform("min").dt.floor("D")
    _day = ((_d.ts - _start).dt.days)
    _usable = (~_d.off_wrist_flag) & _d.hr.notna() & _d.spo2.notna() & (_d.quality >= 60)
    _cov = _usable.groupby([_d.person_id, _day]).sum() / 1440
    _cov = _cov.unstack()
    _cal = _cov.loc[:, :13]
    _days_ok = (_cal >= 0.6).sum(axis=1)
    _delay = ((dev.received_at - dev.ts).dt.total_seconds() / 60).clip(upper=48 * 60)
    _f, _ax = plt.subplots(1, 3, figsize=(15, 4))
    _im = _ax[0].imshow(_cov.to_numpy(), aspect="auto", vmin=0, vmax=1, cmap="viridis")
    _ax[0].axvline(13.5, color="w", ls="--"); _ax[0].set_xlabel("day"); _ax[0].set_ylabel("person"); _ax[0].set_title("Usable-minute fraction per day")
    _f.colorbar(_im, ax=_ax[0])
    _ax[1].hist(_days_ok, bins=range(0, 16)); _ax[1].set_title("Calibration days with ≥60% usable minutes"); _ax[1].set_xlabel("days (of 14)")
    _ax[2].hist(_delay, bins=np.logspace(-1, np.log10(48 * 60), 50)); _ax[2].set_xscale("log"); _ax[2].set_yscale("log")
    _ax[2].set_title("Upload delay (minutes)"); _ax[2].set_xlabel("minutes")
    coverage_stats = {"median_usable_frac": float(_cov.stack().median()),
                      "persons_with_lt_10_good_cal_days": int((_days_ok < 10).sum()),
                      "rows_delayed_over_1h": int((_delay > 60).sum())}
    guard.fig(2, "coverage_and_delay", _f,
              f"Median usable coverage is {coverage_stats['median_usable_frac']:.0%} of minutes per day; "
              f"{coverage_stats['persons_with_lt_10_good_cal_days']} people have fewer than 10 good calibration days, so "
              f"calibration must extend for them rather than finishing on day 14. {coverage_stats['rows_delayed_over_1h']:,} rows "
              "arrive more than an hour late, so alerts must use measurement time and mark backlog as historical.", STATE)
    coverage_stats
    return (coverage_stats,)


@app.cell
def _(STATE, events, guard, np, plt):
    # Custom figure 5: what the evaluation has to find
    _e = events.copy()
    _e["dur_h"] = (_e.end - _e.start).dt.total_seconds() / 3600
    _f, _ax = plt.subplots(1, 2, figsize=(13, 4))
    _c = _e.groupby(["type", "in_calibration"]).size().unstack(fill_value=0)
    _c.plot.barh(stacked=True, ax=_ax[0]); _ax[0].set_title("Injected events by type"); _ax[0].legend(title="in calibration")
    for _t in _e.type.unique():
        _ax[1].scatter(_e.loc[_e.type == _t, "dur_h"], _e.loc[_e.type == _t, "magnitude"], label=_t, s=18)
    _ax[1].set_xscale("log"); _ax[1].set_xlabel("duration (h)"); _ax[1].set_ylabel("magnitude (bpm or SpO₂ points)")
    _ax[1].legend(fontsize=7); _ax[1].set_title("Event duration vs magnitude")
    event_stats = {"n_events": len(_e), "n_physiological": int(_e.physiological.sum()),
                   "persons_event_free": int(100 - _e[_e.physiological].person_id.nunique()),
                   "calibration_contaminated_persons": int(_e[_e.in_calibration].person_id.nunique())}
    guard.fig(2, "event_inventory", _f,
              f"{event_stats['n_events']} injected events ({event_stats['n_physiological']} physiological) from hours to two weeks long; "
              f"{event_stats['calibration_contaminated_persons']} people have an event inside their 14-day calibration and "
              f"{event_stats['persons_event_free']} have no physiological event at all, which gives the long event-free time "
              "needed to measure false alerts per person-day.", STATE)
    event_stats
    return (event_stats,)


@app.cell
def _(STATE, artefact_stats, coverage_stats, event_stats, json, raw_facts):
    (STATE / "eda_summary.json").write_text(json.dumps(
        {"raw": raw_facts, "artefacts": artefact_stats, "coverage": coverage_stats, "events": event_stats},
        indent=2, default=str))
    return


if __name__ == "__main__":
    app.run()

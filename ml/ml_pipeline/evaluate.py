"""Event-level evaluation shared by every detector.

A detector produces, per window, one score per channel (hr, spo2). Scores become alert
episodes (persistence + refractory grouping); alerts are matched to injected events.

Definitions (contract, Gate A):
  * personal path is active only after each person's calibration end
  * an event is detected if an alert on the matching channel is raised for a window inside
    [event start, event end + 2 h]
  * an alert is false if its window lies outside every physiological event (+2 h) of that person
  * alerts are raised at max(window end, available_at); >30 min late -> historical
  * false alerts per person-day = false alerts / monitored person-days (post-calibration)
"""
from __future__ import annotations

import numpy as np
import pandas as pd

HR_TYPES = {"resting_tachycardia", "bradycardia", "gradual_hr_drift"}
SPO2_TYPES = {"hypoxemia_sustained", "gradual_spo2_decline"}
CHANNEL_OF = {**{t: "hr" for t in HR_TYPES}, **{t: "spo2" for t in SPO2_TYPES}}
GRACE = pd.Timedelta("2h")


def load_events(cohorts: list[str], root) -> pd.DataFrame:
    ev = pd.concat([pd.read_csv(root / "data" / c / "truth_events.csv", parse_dates=["start", "full_effect", "end"])
                    for c in cohorts], ignore_index=True)
    ev = ev[ev.physiological].copy()
    ev["channel"] = ev.type.map(CHANNEL_OF)
    return ev


def monitoring_frame(w: pd.DataFrame) -> pd.DataFrame:
    """Post-calibration windows, sorted, with the columns the evaluator needs."""
    m = w[~w.in_calibration].sort_values(["person_id", "win_end"]).reset_index(drop=True)
    return m


def episodes(m: pd.DataFrame, score: np.ndarray, thr: float, channel: str,
             persist: int = 1, refractory_h: float = 6.0) -> pd.DataFrame:
    """Turn window scores into alert episodes. Score NaN never triggers.
    Fires when `persist` consecutive windows are >= thr; then silent until the score has been
    below thr for refractory_h (grouping related readings into one episode)."""
    s = np.nan_to_num(np.asarray(score, float), nan=-np.inf)
    above = s >= thr
    pid = m.person_id.to_numpy()
    win = m.win_end.to_numpy()
    avail = m.available_at.to_numpy()
    out_i = []
    ref = np.timedelta64(int(refractory_h * 3600), "s")
    starts = np.r_[0, np.flatnonzero(pid[1:] != pid[:-1]) + 1, len(pid)]
    for a, b in zip(starts[:-1], starts[1:]):
        idx = np.flatnonzero(above[a:b]) + a
        if not len(idx):
            continue
        run, last_above, armed = 0, None, True
        prev = None
        for i in idx:
            contiguous = prev is not None and i == prev + 1
            run = run + 1 if contiguous else 1
            if last_above is not None and not armed and (win[i] - win[last_above]) >= ref:
                armed = True
            if armed and run >= persist:
                out_i.append(i)
                armed = False
            last_above, prev = i, i
    out_i = np.array(out_i, int)
    if not len(out_i):
        return pd.DataFrame(columns=["person_id", "win_end", "issued_at", "historical", "channel", "score"])
    issued = np.maximum(win[out_i], np.where(pd.isna(avail[out_i]), win[out_i], avail[out_i]))
    return pd.DataFrame({"person_id": pid[out_i], "win_end": win[out_i], "issued_at": issued,
                         "historical": (issued - win[out_i]) > np.timedelta64(30, "m"),
                         "channel": channel, "score": s[out_i]})


def person_days(m: pd.DataFrame) -> pd.Series:
    return m.groupby("person_id").win_end.agg(lambda x: (x.max() - x.min()).total_seconds() / 86400 + 1 / 96)


def match(alerts: pd.DataFrame, ev: pd.DataFrame, m: pd.DataFrame, pdays: float | None = None) -> dict:
    """Detection table per event + alert truth flags + summary metrics (vectorised)."""
    persons = m.person_id.unique()
    cal_end = m.groupby("person_id").win_end.min()
    ev = ev[ev.person_id.isin(persons)].copy()
    ev = ev[ev.end > ev.person_id.map(cal_end)]          # events the personal path can see
    al = alerts.reset_index(drop=True).copy()
    for c in ("win_end", "issued_at"):
        al[c] = pd.to_datetime(al[c])
    al["aid"] = np.arange(len(al))
    j = al[["aid", "person_id", "win_end", "issued_at", "channel"]].merge(
        ev[["person_id", "event_id", "start", "end", "channel"]], on="person_id", suffixes=("", "_ev"))
    j = j[(j.start <= j.win_end) & (j.win_end <= j.end + GRACE)]
    al["true"] = al.aid.isin(j.aid)
    same = j[j.channel == j.channel_ev]
    first_eid = same.drop_duplicates("aid").set_index("aid").event_id
    al["event_id"] = al.aid.map(first_eid).fillna("")
    g = same.groupby("event_id").issued_at.agg(["min", "size"])
    ev["detected"] = ev.event_id.isin(g.index)
    ev["n_alerts"] = ev.event_id.map(g["size"]).fillna(0).astype(int)
    ev["first_alert"] = pd.to_datetime(ev.event_id.map(g["min"].to_dict()))
    ev["delay_h"] = (ev.first_alert - ev.start).dt.total_seconds() / 3600
    if pdays is None:
        pdays = float(person_days(m).sum())
    n_false = int((~al["true"]).sum())
    summ = {
        "n_events": int(len(ev)), "detected": int(ev.detected.sum()),
        "recall": float(ev.detected.mean()) if len(ev) else np.nan,
        "n_alerts": int(len(al)), "false_alerts": n_false, "fa_per_person_day": n_false / pdays,
        "precision": float(al["true"].mean()) if len(al) else np.nan,
        "median_delay_h": float(ev.delay_h.median()) if ev.detected.any() else np.nan,
        "dup_alerts_per_detected": float((ev.n_alerts[ev.detected] - 1).mean()) if ev.detected.any() else np.nan,
        "historical_alerts": int(al.historical.sum()) if len(al) else 0,
    }
    return {"events": ev, "alerts": al.drop(columns="aid"), "summary": summ}


def channel_curve(m, score, channel, ev, thresholds, persist=1):
    """For each threshold: events detected on this channel and this channel's false alerts/person-day."""
    pdays = float(person_days(m).sum())
    rows = []
    for t in thresholds:
        al = episodes(m, score, t, channel, persist)
        r = match(al, ev, m, pdays)
        e = r["events"][r["events"].channel == channel]
        rows.append({"thr": t, "detected": int(e.detected.sum()), "n_events": len(e),
                     "recall": float(e.detected.mean()) if len(e) else np.nan,
                     "fa_pd": r["summary"]["fa_per_person_day"], "n_alerts": len(al)})
    return pd.DataFrame(rows)


def pick_operating_point(curves: dict, budget: float = 0.10, step: float = 0.005):
    """Split the false-alert budget between channels to maximise total detected events."""
    best = None
    for b in np.arange(0, budget + 1e-9, step):
        pick, tot = {}, 0
        for ch, sub in (("hr", b), ("spo2", budget - b)):
            c = curves[ch]
            ok = c[c.fa_pd <= sub + 1e-12]
            if not len(ok):
                pick[ch] = None
                continue
            r = ok.sort_values(["detected", "fa_pd"], ascending=[False, True]).iloc[0]
            pick[ch] = r
            tot += r.detected
        if best is None or tot > best[0]:
            best = (tot, pick)
    return best[1]


def quantile_grid(score, n=40, lo=0.80, hi=0.9995):
    s = np.asarray(score, float)
    s = s[np.isfinite(s)]
    if not len(s):
        return np.array([np.inf])
    return np.unique(np.quantile(s, np.r_[np.linspace(lo, 0.99, n // 2), np.linspace(0.99, hi, n // 2)]))


def evaluate_detector(m, scores: dict, ev, budget=0.10, persist=1, n_grid=40):
    """Full pipeline for one detector on one split: curves, operating point, final metrics."""
    curves = {ch: channel_curve(m, scores[ch], ch, ev, quantile_grid(scores[ch], n_grid), persist) for ch in ("hr", "spo2")}
    op = pick_operating_point(curves, budget)
    thr = {ch: (float(op[ch].thr) if op[ch] is not None else np.inf) for ch in ("hr", "spo2")}
    al = pd.concat([episodes(m, scores[ch], thr[ch], ch, persist) for ch in ("hr", "spo2")], ignore_index=True)
    res = match(al, ev, m)
    res["thresholds"], res["curves"] = thr, curves
    return res


def apply_thresholds(m, scores: dict, thr: dict, ev, persist=1):
    al = pd.concat([episodes(m, scores[ch], thr[ch], ch, persist) for ch in ("hr", "spo2")], ignore_index=True)
    return match(al, ev, m)


def bootstrap_ci(res: dict, m, n=500, seed=0):
    """Person-level bootstrap of recall and false alerts/person-day."""
    rng = np.random.default_rng(seed)
    ev, al = res["events"], res["alerts"]
    people = m.person_id.unique()
    pdays = person_days(m)
    R, F = [], []
    det_by = ev.groupby("person_id").detected.agg(["sum", "size"])
    fa_by = al[~al["true"]].groupby("person_id").size() if len(al) else pd.Series(dtype=float)
    for _ in range(n):
        s = rng.choice(people, len(people), replace=True)
        d = det_by.reindex(s).fillna(0)
        R.append(d["sum"].sum() / max(d["size"].sum(), 1))
        F.append(fa_by.reindex(s).fillna(0).sum() / pdays.reindex(s).sum())
    return {"recall_ci": np.percentile(R, [2.5, 97.5]).tolist(), "fa_pd_ci": np.percentile(F, [2.5, 97.5]).tolist()}

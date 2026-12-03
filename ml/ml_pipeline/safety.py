"""
Fixed safety rules: active from day 1, independent of calibration, never personalised,
never suppressed by the personal baseline. Thresholds follow NEWS2 (Royal College of
Physicians, 2017; chart 2022) score-3 bands, plus the project's absolute 140 bpm limit.
PLACEHOLDERS until reviewed and signed off by a clinician.

  URGENT  SpO2 Scale 1 <= 91 %  (NEWS2 score 3)              sustained >= 5 valid minutes
  URGENT  SpO2 Scale 2 <= 83 %  (NEWS2 Scale 2 score 3)      sustained >= 5 valid minutes
  URGENT  HR >= 131 while not active (NEWS2 score 3)         sustained >= 10 min
  URGENT  HR >= 140 in any context (project limit)           sustained >= 10 min
  URGENT  HR <= 40 (NEWS2 score 3)                           sustained >= 5 min
  CAUTION SpO2 Scale 1 92-93 / Scale 2 84-85 (NEWS2 score 2) sustained >= 30 min, review tier
  CAUTION HR 111-130 while not active (NEWS2 score 2)        sustained >= 30 min, review tier

"Sustained" = a trailing window in which >= 80 % of the minutes have a valid reading and the
median valid reading meets the rule. Readings come from clean_minutes(), so off-wrist, stuck
and low-quality SpO2 are already excluded.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd


@dataclass(frozen=True)
class Rule:
    name: str
    tier: str
    channel: str
    op: str            # "<=" or ">="
    value: float
    minutes: int
    scale: int | None = None
    not_active: bool = False
    upper: float | None = None   # for banded caution rules


RULES = (
    Rule("spo2_low_scale1", "urgent", "spo2", "<=", 91, 5, scale=1),
    Rule("spo2_low_scale2", "urgent", "spo2", "<=", 83, 5, scale=2),
    Rule("hr_high_rest", "urgent", "hr", ">=", 131, 10, not_active=True),
    Rule("hr_high_any", "urgent", "hr", ">=", 140, 10),
    Rule("hr_low", "urgent", "hr", "<=", 40, 5),
    Rule("spo2_caution_scale1", "caution", "spo2", "<=", 93, 30, scale=1),
    Rule("spo2_caution_scale2", "caution", "spo2", "<=", 85, 30, scale=2),
    Rule("hr_caution_rest", "caution", "hr", ">=", 111, 30, not_active=True),
)


def safety_alerts(m: pd.DataFrame, person_id: str, spo2_scale: int, refractory_min: int = 60) -> pd.DataFrame:
    """Evaluate rules on one person's cleaned minute stream (time-ordered by ts).
    Returns alert episodes; a rule re-fires only after it has cleared for refractory_min."""
    t = m.set_index("ts")
    out = []
    for r in RULES:
        if r.scale is not None and r.scale != spo2_scale:
            continue
        x = t[r.channel]
        if r.not_active:
            x = x.where(t.ctx != "active")
        win = f"{r.minutes}min"
        valid = x.notna().rolling(win).mean()
        med = x.rolling(win, min_periods=1).median()
        cond = (med <= r.value) if r.op == "<=" else (med >= r.value)
        fire = (cond & (valid >= 0.8)).to_numpy()
        ts = t.index.to_numpy()
        # episode extraction with refractory period
        idx = np.flatnonzero(fire)
        ep_start = None
        prev = None
        for j in idx:
            if prev is None or (ts[j] - ts[prev]) > np.timedelta64(refractory_min, "m"):
                if ep_start is not None:
                    out.append(_ep(person_id, r, ts[ep_start], ts[prev], t, ep_start))
                ep_start = j
            prev = j
        if ep_start is not None:
            out.append(_ep(person_id, r, ts[ep_start], ts[prev], t, ep_start))
    cols = ["person_id", "rule", "tier", "channel", "fired_at", "last_seen", "available_at", "value"]
    return pd.DataFrame(out, columns=cols)


def _ep(pid, r, start, end, t, j):
    # the alert can only be raised once the triggering minute has been uploaded
    avail = t.received_at.iloc[j]
    return {"person_id": pid, "rule": r.name, "tier": r.tier, "channel": r.channel,
            "fired_at": start, "last_seen": end, "available_at": max(avail, start), "value": r.value}


# ----------------------------------------------------------------------------- v2 (Gate B decision)
FAMILY = {"spo2_low_scale1": "spo2_low", "spo2_low_scale2": "spo2_low", "hr_low": "hr_low",
          "hr_high_rest": "hr_high", "hr_high_any": "hr_high"}
RULE_BY_NAME = {r.name: r for r in RULES}


def confirm_alerts(alerts: pd.DataFrame, m: pd.DataFrame, confirm_min: int = 10, q_min: float = 75.0,
                   need: float = 0.7) -> pd.DataFrame:
    """Confirmation stage. When an urgent rule trips, the band asks the wearer to keep the arm
    still and re-measures. Simulated conservatively as: the next `confirm_min` minutes must have
    >= `need` of minutes with quality >= q_min while not active, and their median must still meet
    the rule. (It does NOT assume the wearer fixes a loose band.) Unconfirmed trips become a
    'check band fit' prompt instead of a clinical alert. Thresholds stay NEWS2 values."""
    a = alerts[alerts.tier == "urgent"].copy()
    t = m.set_index("ts").sort_index()
    conf, med = [], []
    for r in a.itertuples():
        rule = RULE_BY_NAME[r.rule]
        seg = t.loc[r.fired_at + pd.Timedelta("1min"): r.fired_at + pd.Timedelta(f"{confirm_min}min")]
        x = seg[rule.channel].where((seg.quality >= q_min) & (seg.ctx.astype(str) != "active"))
        ok = len(seg) > 0 and x.notna().sum() >= need * confirm_min
        v = float(x.median()) if x.notna().any() else np.nan
        meets = (v <= rule.value) if rule.op == "<=" else (v >= rule.value)
        conf.append(bool(ok and meets)); med.append(v)
    a["confirmed"] = conf
    a["confirm_value"] = med
    a["confirmed_at"] = a.fired_at + pd.Timedelta(f"{confirm_min}min")
    a["available_at"] = np.maximum(a.available_at, a.confirmed_at)
    a["family"] = a.rule.map(FAMILY)
    return a


def review_triggers(confirmed: pd.DataFrame, n_alerts: int = 3, days: int = 7, delay_h: int = 48) -> pd.DataFrame:
    """One clinician-review task per person x rule family once >= n_alerts confirmed alerts occur
    within `days`. Alerts keep firing until the review is completed (delay_h later)."""
    out = []
    for (pid, fam), g in confirmed[confirmed.confirmed].groupby(["person_id", "family"]):
        ts = g.fired_at.sort_values().to_numpy()
        for i in range(n_alerts - 1, len(ts)):
            if ts[i] - ts[i - n_alerts + 1] <= np.timedelta64(days, "D"):
                out.append({"person_id": pid, "family": fam, "requested_at": pd.Timestamp(ts[i]),
                            "completed_at": pd.Timestamp(ts[i]) + pd.Timedelta(f"{delay_h}h")})
                break
    return pd.DataFrame(out, columns=["person_id", "family", "requested_at", "completed_at"])


def apply_review(confirmed: pd.DataFrame, decisions: pd.DataFrame) -> pd.DataFrame:
    """Apply clinician decisions after completion: an individual SpO2 band-offset (threshold
    lowered by the verified band bias, max 5 points) or an individual sleeping-HR low limit.
    Never applied by the algorithm itself; `decisions` must come from a clinician."""
    a = confirmed.copy()
    a["suppressed_by_review"] = False
    for d in decisions.itertuples():
        sel = (a.person_id == d.person_id) & (a.family == d.family) & (a.fired_at >= d.completed_at) & a.confirmed
        if d.family == "spo2_low" and d.spo2_offset < 0:
            lim = a.loc[sel].rule.map(lambda r: RULE_BY_NAME[r].value) + d.spo2_offset
            a.loc[sel, "suppressed_by_review"] = a.loc[sel, "confirm_value"] > lim
        elif d.family == "hr_low" and not np.isnan(d.hr_low_limit):
            a.loc[sel, "suppressed_by_review"] = a.loc[sel, "confirm_value"] > d.hr_low_limit
    return a


def safety_alerts_v2(m: pd.DataFrame, person_id: str, spo2_scale: int, confirm_min: int = 10,
                     q_min: float = 75.0, need: float = 0.7, refractory_min: int = 60,
                     rule_filter=lambda r: r.tier == "urgent") -> pd.DataFrame:
    """Streaming confirmation (replaces confirm_alerts for evaluation). An urgent rule fires at
    minute t only if (a) the original NEWS2 rule tripped within the last confirm_min+5 minutes and
    (b) the last confirm_min minutes of high-quality (q >= q_min), not-active readings still meet
    the threshold with >= need coverage. Re-checked every minute, so a real drop that follows an
    artefact is still caught. Thresholds are the unchanged NEWS2 values."""
    t = m.set_index("ts").sort_index()
    out = []
    for r in RULES:
        if not rule_filter(r) or (r.scale is not None and r.scale != spo2_scale):
            continue
        x = t[r.channel]
        if r.not_active:
            x = x.where(t.ctx.astype(str) != "active")
        valid = x.notna().rolling(f"{r.minutes}min").mean()
        med = x.rolling(f"{r.minutes}min", min_periods=1).median()
        trip = ((med <= r.value) if r.op == "<=" else (med >= r.value)) & (valid >= 0.8)
        trip_recent = trip.astype(float).rolling(f"{confirm_min + 5}min").max() > 0
        hq = x.where((t.quality >= q_min) & (t.ctx.astype(str) != "active"))
        n_hq = hq.notna().astype(float).rolling(f"{confirm_min}min").sum()
        med_hq = hq.rolling(f"{confirm_min}min", min_periods=1).median()
        meets = (med_hq <= r.value) if r.op == "<=" else (med_hq >= r.value)
        fire = (trip_recent & meets & (n_hq >= need * confirm_min)).to_numpy()
        ts = t.index.to_numpy()
        idx = np.flatnonzero(fire)
        prev = None
        for j in idx:
            if prev is None or (ts[j] - ts[prev]) > np.timedelta64(refractory_min, "m"):
                out.append({"person_id": person_id, "rule": r.name, "tier": r.tier, "channel": r.channel,
                            "fired_at": ts[j], "available_at": max(t.received_at.iloc[j], ts[j]),
                            "confirm_value": float(med_hq.iloc[j]), "confirmed": True, "family": FAMILY.get(r.name, r.name)})
            prev = j
    cols = ["person_id", "rule", "tier", "channel", "fired_at", "available_at", "confirm_value", "confirmed", "family"]
    return pd.DataFrame(out, columns=cols)


def safety_alerts_reviewed(m: pd.DataFrame, person_id: str, spo2_scale: int, decisions: pd.DataFrame, **kw) -> pd.DataFrame:
    """Streaming v2 alerts, re-run with clinician-approved individual limits after each review
    completes (SpO2: NEWS2 value + verified band offset; HR low: individual limit)."""
    global RULES
    base = safety_alerts_v2(m, person_id, spo2_scale, **kw)
    d = decisions[decisions.person_id == person_id] if len(decisions) else decisions
    if not len(d):
        return base
    orig = RULES
    try:
        for r in d.sort_values("completed_at").itertuples():
            if r.family == "spo2_low" and getattr(r, "set_scale2", False):
                post = safety_alerts_v2(m[m.ts >= r.completed_at], person_id, 2, **kw)
                base = pd.concat([base[~((base.family == "spo2_low") & (base.fired_at >= r.completed_at))],
                                  post[post.family == "spo2_low"]], ignore_index=True)
                continue
            if r.family == "spo2_low" and r.spo2_offset < 0:
                new = tuple(Rule(**{**x.__dict__, "value": x.value + r.spo2_offset}) if FAMILY.get(x.name) == "spo2_low" else x for x in RULES)
            elif r.family == "hr_low" and not np.isnan(r.hr_low_limit):
                new = tuple(Rule(**{**x.__dict__, "value": r.hr_low_limit}) if x.name == "hr_low" else x for x in RULES)
            else:
                continue
            RULES = new
            post = safety_alerts_v2(m[m.ts >= r.completed_at], person_id, spo2_scale, **kw)
            fam = r.family
            base = pd.concat([base[~((base.family == fam) & (base.fired_at >= r.completed_at))],
                              post[post.family == fam]], ignore_index=True)
    finally:
        RULES = orig
    return base.sort_values("fired_at").reset_index(drop=True)


# ----------------------------------------------------------------------------- review-today tier (2026-12-04)
REVIEW_TODAY_RULE = "spo2_caution_scale2"


def review_today_alerts(m: pd.DataFrame, person_id: str, spo2_scale: int, since: pd.Timestamp | None = None,
                        q_min: float = 80.0, confirm_min: int = 15, refractory_min: int = 360) -> pd.DataFrame:
    """'Review today' notifications for people a clinician has put on NEWS2 Scale 2 (chronic lung
    disease). Scale 2 is urgent only at <= 83 %, so a sustained drop into the 84-85 % band (NEWS2
    Scale-2 score 2) would otherwise produce nothing (the P088 miss on the test set). Same streaming
    quality confirmation as the urgent rules; one notification per 6 h at most. Not urgent, never
    escalates, and it does nothing for Scale-1 people. A drop that stays at 86-87 % (score 1) is
    still not caught: that gap is documented, not fixed."""
    cols = ["person_id", "rule", "tier", "channel", "fired_at", "available_at", "confirm_value", "confirmed", "family"]
    if spo2_scale != 2:
        return pd.DataFrame(columns=cols)
    mm = m if since is None else m[m.ts >= since]
    if not len(mm):
        return pd.DataFrame(columns=cols)
    a = safety_alerts_v2(mm, person_id, 2, confirm_min=confirm_min, q_min=q_min, refractory_min=refractory_min,
                         rule_filter=lambda r: r.name == REVIEW_TODAY_RULE)
    return a.assign(tier="review_today")

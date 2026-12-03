"""Evaluation-harness simulators for the human parts of the system. These use TRUTH, standing in
for what a clinician's reference measurement or a caregiver's answer would reveal. They are
never part of the detector.

  simulate_clinician()  reference check at review time (finger oximeter / ECG stand-in)
  feedback_episodes()   personal-path alerts with per-person feedback learning
"""
from __future__ import annotations

import numpy as np
import pandas as pd

import safety


def simulate_clinician(reviews: pd.DataFrame, truth: pd.DataFrame, minutes: pd.DataFrame,
                       events: pd.DataFrame, seed: int = 0, persons: pd.DataFrame | None = None,
                       scale2_policy: bool = True) -> pd.DataFrame:
    """SpO2: compare a reference oximeter (true SpO2 at rest + N(0,1)) with the band over the
    previous 24 h. If the person is truly fine (ref >= 94) and the band reads >= 2 points low,
    record a band offset of (bias - 1 point margin), max 5. If truly low, change nothing (real problem: keep alerting).
    HR low: if true sleeping HR over the last 3 nights has median >= 38 bpm and no physiological
    event is active, set an individual low limit of min(38, ref-4) bpm (needs ref >= 42). Otherwise change nothing."""
    rng = np.random.default_rng(seed)
    out = []
    for r in reviews.itertuples():
        t = truth[(truth.person_id == r.person_id)]
        mm = minutes[minutes.person_id == r.person_id]
        e = events[(events.person_id == r.person_id) & (events.start <= r.completed_at) & (events.end >= r.completed_at - pd.Timedelta("1D"))]
        dec = {"person_id": r.person_id, "family": r.family, "completed_at": r.completed_at,
               "spo2_offset": 0.0, "hr_low_limit": np.nan, "set_scale2": False, "event_active": bool(len(e))}
        if r.family == "spo2_low":
            win = (t.ts > r.completed_at - pd.Timedelta("24h")) & (t.ts <= r.completed_at) & t.state.isin(["rest", "sleep", "awake_in_bed"])
            ref = float(t.loc[win, "true_spo2"].median()) + rng.normal(0, 1)
            bw = (mm.ts > r.completed_at - pd.Timedelta("24h")) & (mm.ts <= r.completed_at) & (mm.ctx.astype(str) != "active")
            band = float(mm.loc[bw, "spo2"].median())
            dec.update(ref_spo2=ref, band_spo2=band)
            lung = bool(persons.chronic_lung[r.person_id]) if persons is not None else False
            if scale2_policy and lung and ref < 94 and not len(e):
                # stable chronic lung disease with verified low-normal SpO2: clinician prescribes NEWS2 Scale 2
                dec["set_scale2"] = True
            elif ref >= 94 and band - ref <= -2 and not len(e):
                # keep a 1-point safety margin: only correct the part of the bias beyond 1 point
                dec["spo2_offset"] = float(max(-5, np.ceil(band - ref) + 1))
        elif r.family == "hr_low":
            win = (t.ts > r.completed_at - pd.Timedelta("3D")) & (t.ts <= r.completed_at) & (t.state == "sleep")
            ref = float(t.loc[win, "true_hr"].median())
            dec.update(ref_sleep_hr=ref)
            if ref >= 42 and not len(e):
                # individual limit keeps a margin below the person's verified sleeping HR
                dec["hr_low_limit"] = float(min(38.0, np.floor(ref) - 4))
        out.append(dec)
    return pd.DataFrame(out)


# Feedback learning is an evaluation-harness feature. It is OFF in production (ml/service never
# applies it); turning it on needs real caregiver feedback data and a clinician decision.
FEEDBACK_LEARNING_IN_PRODUCTION = False
THR_CAP = 0.995          # no feedback can push a probability threshold above this
LOGIT_STEP = 0.35        # per n_false consecutive "false alarm" answers
LOGIT_MAX = 1.0          # total loosening allowed, in logit units


def _logit(p: float) -> float:
    p = min(max(p, 1e-6), 1 - 1e-6)
    return float(np.log(p / (1 - p)))


def adjusted_threshold(thr: float, shift: float, mode: str = "logit", mult: float = 1.0) -> float:
    """Personal threshold after feedback. 'logit' (current): sigmoid(logit(thr) + shift), never above
    THR_CAP, so a score close to 1 always still alerts. 'multiplicative' (pre-2026-12-04, kept only
    to reproduce the old numbers): thr * mult, which exceeds 1.0 for thr > 0.87 and silences the channel."""
    if mode == "multiplicative":
        return thr * mult
    return min(THR_CAP, float(1 / (1 + np.exp(-(_logit(thr) + shift)))))


def feedback_episodes(m: pd.DataFrame, score: np.ndarray, thr: float, channel: str, events: pd.DataFrame,
                      learn: bool = True, p_respond: float = 0.7, p_wrong: float = 0.1,
                      n_false: int = 3, step: float = 1.15, max_mult: float = 1.5,
                      refractory_h: float = 6.0, seed: int = 0, mode: str = "logit") -> pd.DataFrame:
    """Personal-path alerting with feedback learning. A caregiver answers 70% of alerts and is
    wrong 10% of the time. After `n_false` consecutive 'false alarm' answers, that person's
    threshold on this channel loosens by LOGIT_STEP in logit space (at most LOGIT_MAX, never above
    THR_CAP). Any 'real' answer resets it. Safety rules are never touched by feedback.
    mode='multiplicative' reproduces the old, flawed rule (x`step`, cap x`max_mult`)."""
    rng = np.random.default_rng(seed)
    s = np.nan_to_num(np.asarray(score, float), nan=-np.inf)
    pid, win, avail = m.person_id.to_numpy(), m.win_end.to_numpy(), m.available_at.to_numpy()
    ev = events.copy()
    rows = []
    ref = np.timedelta64(int(refractory_h * 3600), "s")
    starts = np.r_[0, np.flatnonzero(pid[1:] != pid[:-1]) + 1, len(pid)]
    for a, b in zip(starts[:-1], starts[1:]):
        p = pid[a]
        e = ev[ev.person_id == p]
        mult, shift, nf, armed, last_above = 1.0, 0.0, 0, True, None
        for i in range(a, b):
            above = s[i] >= adjusted_threshold(thr, shift, mode, mult)
            if not above:
                if not armed and last_above is not None and (win[i] - win[last_above]) >= ref:
                    armed = True
                continue
            last_above = i
            if not armed:
                continue
            armed = False
            truth = bool(((e.start <= win[i]) & (win[i] <= e.end + pd.Timedelta("2h"))).any())
            issued = max(win[i], avail[i]) if not pd.isna(avail[i]) else win[i]
            rows.append({"person_id": p, "win_end": win[i], "issued_at": issued,
                         "historical": (issued - win[i]) > np.timedelta64(30, "m"),
                         "channel": channel, "score": s[i], "mult": mult,
                         "thr_eff": adjusted_threshold(thr, shift, mode, mult)})
            if learn and rng.random() < p_respond:
                said_true = truth if rng.random() >= p_wrong else not truth
                if said_true:
                    mult, shift, nf = 1.0, 0.0, 0
                else:
                    nf += 1
                    if nf >= n_false:
                        mult, shift, nf = min(max_mult, mult * step), min(LOGIT_MAX, shift + LOGIT_STEP), 0
    return pd.DataFrame(rows, columns=["person_id", "win_end", "issued_at", "historical", "channel", "score", "mult", "thr_eff"])

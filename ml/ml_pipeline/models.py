"""Detectors A-E + simple baselines. Each returns per-window scores {'hr': array, 'spo2': array}
aligned to an evaluate.monitoring_frame (sorted by person, win_end). All scores are past-only."""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, IsolationForest
from sklearn.linear_model import LogisticRegression

import prep


def _roll(m: pd.DataFrame, col_or_arr, k=4, how="mean"):
    s = pd.Series(np.asarray(col_or_arr, float) if not isinstance(col_or_arr, str) else m[col_or_arr].to_numpy(float))
    r = s.groupby(m.person_id.to_numpy()).rolling(k, min_periods=1)
    r = r.mean() if how == "mean" else r.median()
    return r.reset_index(level=0, drop=True).sort_index().to_numpy()


# ----------------------------------------------------------------------------- baselines
def dummy_scores(m):
    """Majority class ('no event') everywhere: never raises an alert."""
    z = np.full(len(m), np.nan)
    return {"hr": z, "spo2": z}


class SharedThresholds:
    """(A) one population normal range for everyone, fit on training windows at rest/still."""

    def fit(self, w_train):
        r = w_train[w_train.ctx.isin(["rest", "still"]) & (w_train.hr_n >= 5)]
        self.hr_med, self.sp_med = r.hr_med.median(), r.spo2_med.median()
        self.hr_sd = (r.hr_med - self.hr_med).abs().median() * 1.4826
        self.sp_sd = (r.spo2_med - self.sp_med).abs().median() * 1.4826
        return self

    def scores(self, m):
        hr1h, sp1h = _roll(m, "hr_med"), _roll(m, "spo2_med")
        return {"hr": np.abs(hr1h - self.hr_med) / self.hr_sd, "spo2": (self.sp_med - sp1h) / self.sp_sd}


def personal_nocontext_scores(w_all, m):
    """(B) personal median/MAD over all calibration windows, no context."""
    cal = w_all[w_all.in_calibration & (w_all.hr_n >= 5)]
    st = cal.groupby("person_id").agg(hm=("hr_med", "median"), sm=("spo2_med", "median"))
    st["hs"] = cal.groupby("person_id").hr_med.apply(lambda v: max((v - v.median()).abs().median() * 1.4826, 2.0))
    st["ss"] = cal.groupby("person_id").spo2_med.apply(lambda v: max((v - v.median()).abs().median() * 1.4826, 0.7))
    s = st.reindex(m.person_id)
    hr1h, sp1h = _roll(m, "hr_med"), _roll(m, "spo2_med")
    return {"hr": np.abs(hr1h - s.hm.to_numpy()) / s.hs.to_numpy(), "spo2": (s.sm.to_numpy() - sp1h) / s.ss.to_numpy()}


def cusum_scores(m, k=1.0, drift_w=1.0, source="anchor", leak=0.98):
    """(C) contextual personal baseline + quality gating (already in data) + CUSUM persistence
    + anchored drift. Two-sided for HR, low-side for SpO2. Missing windows decay the sums."""
    hz = m[f"hr_z_{source}"].to_numpy(float)
    sz = m[f"spo2_z_{source}"].to_numpy(float)
    pid = m.person_id.to_numpy()
    n = len(m)
    hp, hn, sn = np.zeros(n), np.zeros(n), np.zeros(n)
    a = b = c = 0.0
    for i in range(n):
        if i and pid[i] != pid[i - 1]:
            a = b = c = 0.0
        if np.isnan(hz[i]):
            a *= leak; b *= leak
        else:
            z = np.clip(hz[i], -10, 10)
            a = max(0.0, a + z - k); b = max(0.0, b - z - k)
        if np.isnan(sz[i]):
            c *= leak
        else:
            c = max(0.0, c - np.clip(sz[i], -10, 10) - k)
        hp[i], hn[i], sn[i] = a, b, c
    hr_drift = np.abs(m.hr_drift_3d.to_numpy(float)) / m.hr_cal_mad.to_numpy(float)
    sp_drift = -m.spo2_drift_3d.to_numpy(float) / m.spo2_cal_mad.to_numpy(float)
    return {"hr": np.fmax(np.maximum(hp, hn), drift_w * np.nan_to_num(hr_drift) * 4),
            "spo2": np.fmax(sn, drift_w * np.nan_to_num(sp_drift) * 4)}


# ----------------------------------------------------------------------------- supervised
class PerChannelClassifier:
    """One classifier per channel (y_hr, y_spo2) on the step-7 features; scores smoothed over 1 h."""

    def __init__(self, make, features=prep.FEATURES, pre=None, smooth=4):
        self.make, self.features, self.pre, self.smooth = make, features, pre, smooth

    def _X(self, df):
        X = df[self.features]
        return self.pre.transform(X) if self.pre is not None else X

    def fit(self, w_train):
        tr = w_train[~w_train.in_calibration & (w_train.ctx != "none")]
        X = self._X(tr)
        self.models = {ch: self.make().fit(X, tr[f"y_{ch}"].to_numpy()) for ch in ("hr", "spo2")}
        return self

    def scores(self, m):
        X = self._X(m)
        out = {}
        for ch, mdl in self.models.items():
            p = mdl.predict_proba(X)[:, 1]
            p = np.where(m.ctx.to_numpy() == "none", np.nan, p)
            out[ch] = _roll(m, p, self.smooth) if self.smooth > 1 else p
        return out


def make_logreg():
    return LogisticRegression(class_weight="balanced", max_iter=500, C=1.0)


def make_hgb(lr=0.1, leaves=31, l2=1.0, max_iter=300):
    return lambda: HistGradientBoostingClassifier(learning_rate=lr, max_leaf_nodes=leaves, l2_regularization=l2,
                                                  max_iter=max_iter, class_weight="balanced", random_state=0)


# ----------------------------------------------------------------------------- unsupervised per person
ISO_FEATS = ["hr_z_anchor", "spo2_z_anchor", "hr_z_1h", "spo2_z_1h", "hr_z_4h", "spo2_z_4h", "accel_mean", "spo2_min3_dev"]


def isoforest_scores(w_all, m, n_estimators=100, seed=0):
    """(E) Isolation Forest per person, calibrated only on that person's calibration windows.
    Channel attribution: the anomaly score is split by which channel deviates more (1 h z)."""
    out = np.full(len(m), np.nan)
    for pid, idx in m.groupby("person_id").indices.items():
        cal = w_all[(w_all.person_id == pid) & w_all.in_calibration & (w_all.hr_n >= 5)][ISO_FEATS].fillna(0)
        iso = IsolationForest(n_estimators=n_estimators, random_state=seed).fit(cal)
        X = m.iloc[idx][ISO_FEATS].fillna(0)
        out[idx] = -iso.decision_function(X)
    out = np.where(m.ctx.to_numpy() == "none", np.nan, out)
    s = _roll(m, out, 4)
    ha, sa = np.abs(m.hr_z_1h.fillna(0).to_numpy()), np.clip(-m.spo2_z_1h.fillna(0).to_numpy(), 0, None)
    share = ha / (ha + sa + 1e-6)
    return {"hr": s * share, "spo2": s * (1 - share)}

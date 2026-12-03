"""
Streaming-safe preprocessing for the personalised wristband baseline.

Every function here uses only one person's past (rolling windows are trailing), so the same
code runs in training, evaluation and production. Nothing here reads truth files.

Per person:
    clean_minutes()          step 4  dedupe, off-wrist, stuck runs, suspected undetected removal, quality gating
    add_context()            step 5  movement-based context per minute (active / rest / still)
    build_windows()          step 5  15-min windows with availability time (handles late uploads)
    sensor_health()          step 5  sensor status per window -> user-facing "check your band" notifications
    PersonalBaseline         step 7  calibration (>=14 days, extended if data is thin) + anchored adaptive offset
                                     (per-person median/MAD from the person's own past; no labels)
Fixed NEWS2-aligned safety rules live in safety.py.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd

WIN = "15min"
WIN_MIN = 15


@dataclass
class CleanParams:
    q_spo2: float = 65.0          # min band quality for SpO2 to count (candidate for tuning on validation)
    q_hr: float = 50.0
    motion_spo2: float = 0.10     # 5-min mean accel above this -> SpO2 not trusted
    stuck_run: int = 10           # identical (hr, spo2) for >= this many minutes -> stuck sensor
    offwrist_still: float = 0.003 # accel so low the band may be lying on a table
    offwrist_hr_jump: float = 15.0


# ----------------------------------------------------------------------------- step 4
def clean_minutes(dev: pd.DataFrame, p: CleanParams = CleanParams()) -> tuple[pd.DataFrame, dict]:
    """One person's raw device rows -> one row per measured minute with validity flags."""
    rep = {"rows_in": len(dev)}
    d = dev.sort_values("received_at", kind="stable").drop_duplicates("ts", keep="first")
    rep["duplicates_removed"] = rep["rows_in"] - len(d)
    d = d.sort_values("ts").reset_index(drop=True)
    d["hr_raw"], d["spo2_raw"] = d.hr, d.spo2
    off = d.off_wrist_flag.to_numpy(bool)

    # stuck sensor: identical consecutive (hr, spo2) over contiguous minutes
    same = (d.hr.eq(d.hr.shift()) & d.spo2.eq(d.spo2.shift()) & d.hr.notna()
            & (d.ts.diff() == pd.Timedelta("1min")))
    run_id = (~same).cumsum()
    run_len = run_id.map(run_id.value_counts())          # rows in run (first row + repeats)
    stuck = (run_len >= p.stuck_run).to_numpy() & ~off

    ts_idx = d.set_index("ts")
    acc20 = ts_idx.accel_mag.rolling("20min").median().to_numpy()
    hr_jump = ts_idx.hr.diff().abs().rolling("10min").median().to_numpy()
    q10 = ts_idx.quality.rolling("10min").median().to_numpy()
    suspect = (~off) & (acc20 < p.offwrist_still) & ((hr_jump > p.offwrist_hr_jump) | (q10 < 40))
    acc5 = ts_idx.accel_mag.rolling("5min").mean().to_numpy()

    base_ok = ~off & ~stuck & ~suspect
    q = d.quality.to_numpy()
    hr_valid = base_ok & d.hr.notna().to_numpy() & (q >= p.q_hr)
    sp_valid = base_ok & d.spo2.notna().to_numpy() & (q >= p.q_spo2) & (acc5 < p.motion_spo2)
    d["hr"] = np.where(hr_valid, d.hr, np.nan).astype("float32")
    d["spo2"] = np.where(sp_valid, d.spo2, np.nan).astype("float32")
    d["off_wrist"], d["stuck"], d["suspect_offwrist"] = off, stuck, suspect
    d["acc5"] = acc5.astype("float32")
    rep.update({
        "off_wrist_rows": int(off.sum()), "stuck_rows": int(stuck.sum()), "suspect_offwrist_rows": int(suspect.sum()),
        "hr_valid_before": int(d.hr_raw.notna().sum()), "hr_valid_after": int(hr_valid.sum()),
        "spo2_valid_before": int(d.spo2_raw.notna().sum()), "spo2_valid_after": int(sp_valid.sum()),
        "late_rows_over_30min": int(((d.received_at - d.ts) > pd.Timedelta("30min")).sum()),
    })
    return d, rep


# ----------------------------------------------------------------------------- step 5
ACTIVE, REST, STILL = "active", "rest", "still"


def add_context(m: pd.DataFrame, active_thr: float = 0.08, still_thr: float = 0.015) -> pd.DataFrame:
    """Movement-only context per minute (past-only). 'still' ~ asleep or lying still."""
    acc15 = m.set_index("ts").accel_mag.rolling("15min").mean().to_numpy()
    ctx = np.where(m.acc5 >= active_thr, ACTIVE, np.where(acc15 < still_thr, STILL, REST))
    ctx = np.where(m.off_wrist | m.suspect_offwrist, "none", ctx)
    m = m.copy()
    m["ctx"] = ctx
    return m


def build_windows(m: pd.DataFrame, person_id: str) -> pd.DataFrame:
    """15-min windows on measurement time; `available_at` = arrival of the window's last row.
    A detector may act on a window only after available_at (late backlog -> historical)."""
    t = m.set_index("ts")
    grp = pd.Grouper(freq=WIN, label="right", closed="left")
    g = t.groupby(grp)
    sp3 = t.spo2.rolling("3min", min_periods=2).median()
    ctx_d = pd.get_dummies(t.ctx).reindex(columns=[ACTIVE, REST, STILL], fill_value=False).astype("float32")
    ctx_w = ctx_d.groupby(grp).mean().add_prefix("ctx_")
    w = pd.DataFrame({
        "n_rows": g.hr_raw.size(), "hr_n": g.hr.count(), "spo2_n": g.spo2.count(),
        "hr_med": g.hr.median(), "hr_p10": g.hr.quantile(0.1), "hr_p90": g.hr.quantile(0.9),
        "spo2_med": g.spo2.median(), "spo2_p10": g.spo2.quantile(0.1),
        "spo2_min3": sp3.groupby(grp).min(),
        "accel_mean": g.accel_mag.mean(), "quality_mean": g.quality.mean(),
        "offwrist_frac": g.off_wrist.mean(), "stuck_frac": g.stuck.mean(), "suspect_frac": g.suspect_offwrist.mean(),
        "available_at": g.received_at.max(),
    }).join(ctx_w)
    full = pd.date_range(m.ts.min().floor("D") + pd.Timedelta(WIN), m.ts.max().floor("D") + pd.Timedelta("1D"), freq=WIN)
    w = w.reindex(full)
    w.index.name = "win_end"
    w = w.reset_index()
    w["n_rows"] = w.n_rows.fillna(0)
    w["delivered_frac"] = (w.n_rows / WIN_MIN).astype("float32")
    w["person_id"] = person_id
    w_start = w.win_end - pd.Timedelta(WIN)
    w["day"] = ((w_start - w_start.min()).dt.total_seconds() // 86400).astype(int)
    w["hour"] = (w_start.dt.hour + w_start.dt.minute / 60).astype("float32")
    cc = w[["ctx_active", "ctx_rest", "ctx_still"]]
    dom = np.array([ACTIVE, REST, STILL])[cc.fillna(-1).to_numpy().argmax(1)]
    w["ctx"] = np.where(cc.fillna(0).max(axis=1) >= 0.5, dom, "mixed")
    w.loc[(w.n_rows == 0) | (w.offwrist_frac >= 0.5), "ctx"] = "none"
    return w


def sensor_health(w: pd.DataFrame) -> pd.DataFrame:
    """Per-window sensor status from device data only."""
    w = w.copy()
    poor = (w.offwrist_frac < 0.5) & (w.n_rows >= 8) & (w.ctx != ACTIVE) & \
           ((w.spo2_n / w.n_rows.clip(lower=1)) < 0.4)
    w["sensor_status"] = np.select(
        [w.offwrist_frac >= 0.5, w.n_rows < 3, w.stuck_frac >= 0.5, w.suspect_frac >= 0.5, poor],
        ["off_wrist", "no_data", "stuck", "suspect_offwrist", "poor_signal"], "ok")
    return w


def sensor_notifications(w: pd.DataFrame, poor_windows: int = 3, offwrist_hours: float = 3.0,
                         nodata_hours: float = 2.0) -> pd.DataFrame:
    """Persistent sensor problems -> user/caregiver notifications (not clinical alerts):
    check_fit (poor signal / stuck), wear_reminder (off wrist), connection (no uploads)."""
    out = []
    s, t = w.sensor_status.to_numpy(), w.win_end.to_numpy()
    rules = [("check_fit", np.isin(s, ["poor_signal", "stuck"]), poor_windows),
             ("wear_reminder", np.isin(s, ["off_wrist", "suspect_offwrist"]), int(offwrist_hours * 4)),
             ("connection", s == "no_data", int(nodata_hours * 4))]
    for kind, mask, k in rules:
        run = 0
        for i, flag in enumerate(mask):
            run = run + 1 if flag else 0
            if run == k:
                out.append({"person_id": w.person_id.iloc[0], "kind": kind,
                            "start": t[i - k + 1] - np.timedelta64(15, "m"), "notified_at": t[i]})
    return pd.DataFrame(out, columns=["person_id", "kind", "start", "notified_at"])


# ----------------------------------------------------------------------------- step 7
CHANNELS = {"hr": "hr_med", "spo2": "spo2_med"}
MAD_FLOOR = {"hr": 2.0, "spo2": 0.7}
CAL_CONTEXTS = ["night_still", "day_still", REST, ACTIVE]


def ctx_key(w: pd.DataFrame, night_hours: np.ndarray) -> np.ndarray:
    night = np.isin(np.floor(w.hour.to_numpy()).astype(int), night_hours)
    c = w.ctx.to_numpy()
    return np.where(c == STILL, np.where(night, "night_still", "day_still"), c)


@dataclass
class BaselineParams:
    min_days: int = 14
    max_days: int = 28
    good_day_cov: float = 0.6
    min_good_days: int = 10
    min_windows_ctx: int = 120       # 30 h each of usable 'still' and 'rest'
    max_step: dict = field(default_factory=lambda: {"hr": 0.5, "spo2": 0.15})   # per-day cap
    ew_halflife_days: float = 14.0
    exclude_z: float = 2.5


class PersonalBaseline:
    """Frozen anchor from calibration + slowly adapting offset (per person, own past only).

    * Calibration ends at the first day >= min_days with enough usable data, else extends (<= max_days).
      Band removal is allowed: only usable windows count.
    * Robust stats per channel x context: median and 1.4826*MAD with floors.
    * Adaptive offset: daily, exponentially weighted, step-capped, and only from windows within
      exclude_z of the anchor, so an ongoing abnormal episode is not absorbed as 'normal'.
    * Anchor stays frozen: drift features compare to it, so slow changes remain visible.
    """

    def __init__(self, params: BaselineParams = BaselineParams()):
        self.p = params

    def calibration_end_day(self, w: pd.DataFrame) -> int:
        usable = (w.hr_n >= 5).to_numpy()
        daily_cov = pd.Series(usable).groupby(w.day.to_numpy()).mean()
        for d in range(self.p.min_days, self.p.max_days + 1):
            sel = (w.day < d).to_numpy() & usable
            good_days = int((daily_cov.loc[:d - 1] >= self.p.good_day_cov).sum())
            k = w.ctx[sel].value_counts()
            if (good_days >= self.p.min_good_days and k.get(STILL, 0) >= self.p.min_windows_ctx
                    and k.get(REST, 0) >= self.p.min_windows_ctx):
                return d
        return self.p.max_days

    def calibrate(self, w: pd.DataFrame) -> "PersonalBaseline":
        self.cal_end = self.calibration_end_day(w)
        cal = w[(w.day < self.cal_end) & (w.hr_n >= 5)]
        still_by_hour = (cal.ctx == STILL).groupby(np.floor(cal.hour).astype(int)).mean()
        self.night_hours = still_by_hour[still_by_hour >= 0.5].index.to_numpy()
        keys = ctx_key(cal, self.night_hours)
        self.anchor = {}
        for ch, col in CHANNELS.items():
            for c in CAL_CONTEXTS + ["all"]:
                v = cal[col][keys == c] if c != "all" else cal[col]
                v = v.dropna()
                if len(v) < 8:
                    v = cal[col].dropna()
                med = float(v.median()) if len(v) else np.nan
                mad = float((v - med).abs().median() * 1.4826) if len(v) else np.nan
                self.anchor[(ch, c)] = (med, max(mad, MAD_FLOOR[ch]), int(len(v)))
        return self

    def transform(self, w: pd.DataFrame) -> pd.DataFrame:
        w = w.copy().reset_index(drop=True)
        keys = ctx_key(w, self.night_hours)
        w["ctx_key"] = keys
        w["in_calibration"] = (w.day < self.cal_end).to_numpy()
        w["cal_end_day"] = self.cal_end
        day = w.day.to_numpy()
        alpha = 1 - 0.5 ** (1 / self.p.ew_halflife_days)
        for ch, col in CHANNELS.items():
            stats = np.array([self.anchor.get((ch, k), self.anchor[(ch, "all")])[:2] for k in keys])
            med_a, mad_a = stats[:, 0], stats[:, 1]
            x = w[col].to_numpy(dtype=float)
            z_a = (x - med_a) / mad_a
            offset = {c: 0.0 for c in CAL_CONTEXTS}
            off_arr = np.zeros(len(w))
            for d in range(int(day.max()) + 1):
                idx = np.flatnonzero(day == d)
                off_arr[idx] = [offset.get(k, 0.0) for k in keys[idx]]
                if d + 1 < self.cal_end:
                    continue
                for c in CAL_CONTEXTS:          # update with today's clean windows -> used from tomorrow
                    sel = idx[keys[idx] == c]
                    ok = ~np.isnan(x[sel]) & (np.abs(z_a[sel]) < self.p.exclude_z)
                    if ok.sum() >= 8:
                        target = np.median(x[sel][ok]) - self.anchor[(ch, c)][0]
                        offset[c] += float(np.clip(alpha * (target - offset[c]),
                                                   -self.p.max_step[ch], self.p.max_step[ch]))
            w[f"{ch}_base_anchor"] = med_a.astype("float32")
            w[f"{ch}_cal_mad"] = mad_a.astype("float32")
            w[f"{ch}_z_anchor"] = z_a.astype("float32")
            w[f"{ch}_offset_adapt"] = off_arr.astype("float32")
            w[f"{ch}_z_adapt"] = ((x - (med_a + off_arr)) / mad_a).astype("float32")
            zs = pd.Series(z_a)
            for k, name in [(4, "1h"), (16, "4h"), (96, "24h")]:
                w[f"{ch}_z_{name}"] = zs.rolling(k, min_periods=max(2, k // 4)).mean().astype("float32")
            w[f"{ch}_valid_1h"] = pd.Series(~np.isnan(x)).rolling(4, min_periods=1).mean().astype("float32")
            daily = pd.Series(x).groupby(day).median() - self.anchor[(ch, "all")][0]
            w[f"{ch}_drift_3d"] = w.day.map(daily.shift(1).rolling(3, min_periods=2).mean()).astype("float32")
            w[f"{ch}_drift_7d"] = w.day.map(daily.shift(1).rolling(7, min_periods=4).mean()).astype("float32")
        w["spo2_min3_dev"] = (w.spo2_min3 - w.spo2_base_anchor).astype("float32")
        w["tod_sin"] = np.sin(2 * np.pi * w.hour / 24).astype("float32")
        w["tod_cos"] = np.cos(2 * np.pi * w.hour / 24).astype("float32")
        return w


FEATURES = [
    "hr_med", "hr_p10", "hr_p90", "spo2_med", "spo2_p10", "spo2_min3", "accel_mean", "quality_mean",
    "hr_n", "spo2_n", "delivered_frac", "ctx_active", "ctx_rest", "ctx_still",
    "hr_base_anchor", "spo2_base_anchor", "hr_cal_mad", "spo2_cal_mad",
    "hr_z_anchor", "hr_z_adapt", "hr_z_1h", "hr_z_4h", "hr_z_24h", "hr_valid_1h", "hr_drift_3d", "hr_drift_7d",
    "spo2_z_anchor", "spo2_z_adapt", "spo2_z_1h", "spo2_z_4h", "spo2_z_24h", "spo2_valid_1h",
    "spo2_drift_3d", "spo2_drift_7d", "spo2_min3_dev", "tod_sin", "tod_cos", "spo2_scale",
]


def process_person(dev_p: pd.DataFrame, person_id: str, spo2_scale: int,
                   clean_p: CleanParams = CleanParams(), base_p: BaselineParams = BaselineParams()):
    m, rep = clean_minutes(dev_p, clean_p)
    m = add_context(m)
    w = sensor_health(build_windows(m, person_id))
    pb = PersonalBaseline(base_p).calibrate(w)
    w = pb.transform(w)
    w["spo2_scale"] = spo2_scale
    rep.update({"person_id": person_id, "cal_end_day": pb.cal_end, "n_night_hours": int(len(pb.night_hours))})
    return m, w, pb, rep

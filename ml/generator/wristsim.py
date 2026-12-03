"""
wristsim — synthetic longitudinal wristband data for older adults.

Version: 0.2.0

Generates, per simulated person, minute-level (configurable) heart rate, SpO2,
movement and a device quality score, as a wristband would report them, plus a
SEPARATE hidden truth layer used only for evaluation.

Outputs (one folder per cohort):
  device_input.parquet   what the band/backend sees        -> detector input
  truth_minute.parquet   true HR/SpO2, true state, artefact -> evaluation only
  truth_events.csv       injected physiological events      -> evaluation only
  truth_artefacts.csv    injected sensor/connectivity faults -> evaluation only
  persons.csv            hidden per-person traits            -> evaluation/slicing only
  config.json            exact config + version + seed

Every number below is a DOCUMENTED ASSUMPTION (see ASSUMPTIONS.md), not a
measured property of any real device. Replace with values estimated from real
recordings (your band, PMData/LifeSnaps, BIDMC) as they become available.
"""
from __future__ import annotations

import argparse
import json
from dataclasses import dataclass, asdict, field
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.signal import lfilter

VERSION = "0.2.0"

# truth state codes
SLEEP, AWAKE_IN_BED, REST, LIGHT, WALK = 0, 1, 2, 3, 4
STATE_NAMES = {SLEEP: "sleep", AWAKE_IN_BED: "awake_in_bed", REST: "rest", LIGHT: "light", WALK: "walk"}

# artefact codes (truth)
ART_NONE, ART_MOTION, ART_CONTACT, ART_STUCK, ART_OFFWRIST = 0, 1, 2, 3, 4
ART_NAMES = {ART_NONE: "none", ART_MOTION: "motion", ART_CONTACT: "poor_contact",
             ART_STUCK: "stuck", ART_OFFWRIST: "off_wrist"}

EVENT_TYPES = ["hypoxemia_sustained", "resting_tachycardia", "bradycardia",
               "gradual_hr_drift", "gradual_spo2_decline", "routine_disruption"]


@dataclass
class Config:
    profile: str = "default"
    id_prefix: str = ""                      # person-id prefix; default: P (main) / S (shifted)
    n_persons: int = 100
    n_days: int = 42
    calibration_days: int = 14
    interval_s: int = 60
    seed: int = 7
    start_date: str = "2026-09-01"
    # cohort mix
    p_chronic_lung: float = 0.15
    p_beta_blocker: float = 0.20
    p_low_compliance: float = 0.10              # people who leave the band off for whole/half days
    # sensor behaviour
    hr_noise_range: tuple = (1.0, 3.0)
    spo2_noise_range: tuple = (0.5, 1.2)
    contact_episodes_per_day_max: float = 3.0
    p_long_contact_night: float = 0.03          # per night: loose band for 2-4 h
    stuck_per_day: float = 0.15
    motion_artefact_scale: float = 1.0
    offwrist_detect_prob: float = 0.92          # band's own off-wrist flag sensitivity
    skin_tone_bias_max: float = 1.5             # SpO2 overestimation (points) at low true SpO2, darkest tone
    spo2_person_bias_sd: float = 1.8            # per-person systematic offset; gives Arms ~2.4-3 at rest (EmbracePlus 2.4, FDA limit 3.5)
    activity_hr_noise_factor: float = 1.3       # Bent et al. 2020: activity error ~30% higher than rest
    # connectivity
    packet_minutes: int = 5
    packet_loss_range: tuple = (0.005, 0.03)
    outages_per_week: float = 1.0
    buffer_hours: float = 24.0
    duplicate_packet_prob: float = 0.005
    # events
    p_no_monitoring_event: float = 0.25
    max_monitoring_events: int = 3
    p_calibration_contaminated: float = 0.12
    event_type_weights: dict = field(default_factory=lambda: {
        "hypoxemia_sustained": 0.24, "resting_tachycardia": 0.22, "bradycardia": 0.12,
        "gradual_hr_drift": 0.14, "gradual_spo2_decline": 0.13, "routine_disruption": 0.15})
    # event shape scales (shifted profile changes these)
    event_magnitude_scale: float = 1.0
    event_duration_scale: float = 1.0


def shifted_config(**kw) -> Config:
    """Out-of-distribution cohort for the stress test: noisier sensor, looser
    bands, worse connectivity, smaller/shorter events, more lung disease."""
    c = Config(profile="shifted", n_persons=40, seed=1001, p_chronic_lung=0.30,
               hr_noise_range=(2.0, 4.5), spo2_noise_range=(0.9, 1.8),
               contact_episodes_per_day_max=5.0, p_long_contact_night=0.07,
               stuck_per_day=0.3, motion_artefact_scale=1.5, offwrist_detect_prob=0.85,
               packet_loss_range=(0.02, 0.06), outages_per_week=2.0,
               event_magnitude_scale=0.8, event_duration_scale=0.7)
    for k, v in kw.items():
        setattr(c, k, v)
    return c


# ----------------------------------------------------------------------------- helpers
def lowpass(x, alpha, x0=None):
    """First-order smoothing: physiological response lag."""
    zi = [(1 - alpha) * (x[0] if x0 is None else x0)]
    y, _ = lfilter([alpha], [1, -(1 - alpha)], x, zi=zi)
    return y


def ar1(rng, n, phi, sd):
    eps = rng.normal(0, sd * np.sqrt(1 - phi ** 2), n)
    return lfilter([1], [1, -phi], eps)


def ramp_profile(n, start, onset, end, recovery):
    """0 -> 1 linear over `onset` steps from start, 1 until end-recovery, -> 0 at end."""
    p = np.zeros(n)
    s, e = max(start, 0), min(end, n)
    if e <= s:
        return p
    idx = np.arange(s, e)
    up = np.clip((idx - start) / max(onset, 1), 0, 1)
    down = np.clip((end - idx) / max(recovery, 1), 0, 1) if recovery > 0 else 1.0
    p[s:e] = np.minimum(up, down)
    return p


# ----------------------------------------------------------------------------- persons
def draw_person(rng, pid, cfg: Config):
    lung = rng.random() < cfg.p_chronic_lung
    bb = rng.random() < cfg.p_beta_blocker
    hr_rest = float(np.clip(rng.normal(70, 7), 50, 95)) - (6 if bb else 0)
    low_comp = rng.random() < cfg.p_low_compliance
    p = dict(
        person_id=pid,
        age=int(rng.integers(65, 93)),
        sex=str(rng.choice(["F", "M"])),
        chronic_lung=bool(lung),
        beta_blocker=bool(bb),
        fitzpatrick=int(rng.integers(1, 7)),
        hr_rest=hr_rest,
        hr_sleep_drop=float(rng.uniform(4, 12)),
        hr_light_gain=float(rng.uniform(4, 10)) * (0.6 if bb else 1),
        hr_walk_gain=float(rng.uniform(12, 30)) * (0.5 if bb else 1),
        hr_ar_sd=float(rng.uniform(1.5, 3.5)),
        hr_day_sd=float(rng.uniform(1.0, 3.0)),
        spo2_base=float(np.clip(rng.normal(92.5, 1.2), 89, 95)) if lung
        else float(np.clip(rng.normal(96, 1.0), 93.5, 98.5)),
        spo2_sleep_drop=float(rng.uniform(1, 3)) if lung else float(rng.uniform(0.3, 1.5)),
        spo2_exertion_drop=float(rng.uniform(1, 3)) if lung else 0.0,
        bedtime_h=float(np.clip(rng.normal(22.0, 0.7), 20, 24.5)),
        wake_h=float(np.clip(rng.normal(6.3, 0.6), 4.5, 8.5)),
        nap_prob=float(rng.uniform(0.1, 0.6)),
        walks_per_day=float(rng.uniform(0.5, 3.0)),
        p_light=float(rng.uniform(0.15, 0.45)),
        charge_prob=float(rng.uniform(0.7, 1.0)),
        night_removal_prob=float(rng.uniform(0.0, 0.12)),
        low_compliance=bool(low_comp),
        skip_day_prob=float(rng.uniform(0.25, 0.5)) if low_comp else 0.0,
        loose_band=float(rng.uniform(0, 1)),
        hr_noise=float(rng.uniform(*cfg.hr_noise_range)),
        spo2_noise=float(rng.uniform(*cfg.spo2_noise_range)),
        packet_loss=float(rng.uniform(*cfg.packet_loss_range)),
        spo2_bias=float(rng.normal(0, cfg.spo2_person_bias_sd)),
        spo2_scale=2 if (lung and rng.random() < 0.6) else 1,   # clinician-prescribed NEWS2 scale (enrolment info)
        start_offset_days=int(rng.integers(0, 30)),
    )
    return p


# ----------------------------------------------------------------------------- events
def draw_events(rng, p, cfg: Config, steps_per_day, n):
    """Event schedule (truth). Times in steps."""
    spd = steps_per_day
    hour = spd / 24
    events = []
    types = list(cfg.event_type_weights)
    w = np.array([cfg.event_type_weights[t] for t in types]); w = w / w.sum()

    def make(etype, earliest_day, latest_day):
        ds, ms = cfg.event_duration_scale, cfg.event_magnitude_scale
        start = int(rng.uniform(earliest_day, latest_day) * spd)
        if etype == "hypoxemia_sustained":
            dur = int(rng.uniform(1, 8) * hour * ds); onset = int(rng.uniform(0.25, 1) * hour)
            mag = rng.uniform(4, 9) * ms; rec = int(0.5 * hour)
        elif etype == "resting_tachycardia":
            dur = int(rng.uniform(12, 72) * hour * ds); onset = int(rng.uniform(2, 8) * hour)
            mag = rng.uniform(12, 25) * ms; rec = int(4 * hour)
        elif etype == "bradycardia":
            dur = int(rng.uniform(0.5, 6) * hour * ds); onset = int(rng.uniform(2, 15) / 60 * hour)
            mag = rng.uniform(15, 25) * ms; rec = int(0.25 * hour)
        elif etype == "gradual_hr_drift":
            dur = int(rng.uniform(7, 14) * spd); onset = dur
            mag = rng.uniform(10, 18) * ms; rec = 0
        elif etype == "gradual_spo2_decline":
            dur = int(rng.uniform(7, 14) * spd); onset = dur
            mag = rng.uniform(2.5, 5) * ms; rec = 0
        else:  # routine_disruption
            # align to an evening
            day = start // spd
            start = int(day * spd + (p["bedtime_h"] - 1) * hour)
            dur = int(rng.integers(2, 5) * spd); onset = 0; mag = 1.0; rec = 0
        end = min(start + max(dur, 1), n)
        if etype.startswith("gradual"):
            end = min(start + dur + int(rng.uniform(2, 6) * spd), n)  # plateau after drift
        return dict(type=etype, start=start, end=end, onset=max(onset, 1),
                    recovery=rec, magnitude=float(mag))

    def overlaps(e):
        return any(not (e["end"] + spd // 2 < o["start"] or e["start"] > o["end"] + spd // 2) for o in events)

    # calibration contamination
    if rng.random() < cfg.p_calibration_contaminated:
        et = str(rng.choice(["hypoxemia_sustained", "resting_tachycardia", "bradycardia", "gradual_hr_drift"]))
        events.append(make(et, 2, cfg.calibration_days - 4))
    # monitoring-period events
    if rng.random() >= cfg.p_no_monitoring_event:
        k = int(rng.integers(1, cfg.max_monitoring_events + 1))
        tries = 0
        while k and tries < 50:
            tries += 1
            et = str(rng.choice(types, p=w))
            latest = cfg.n_days - (8 if et.startswith("gradual") else 1)
            e = make(et, cfg.calibration_days + 0.5, latest)
            if not overlaps(e):
                events.append(e); k -= 1
    for e in events:
        e["in_calibration"] = bool(e["start"] < cfg.calibration_days * spd)
    return events


# ----------------------------------------------------------------------------- behaviour
def simulate_states(rng, p, cfg, events, spd, n):
    hour = spd / 24
    m = hour / 60  # steps per minute
    state = np.empty(n, np.int8)
    # awake background blocks: rest / light
    t = 0
    while t < n:
        L = int(rng.uniform(10, 60) * m) + 1
        state[t:t + L] = LIGHT if rng.random() < p["p_light"] else REST
        t += L
    disrupted = np.zeros(cfg.n_days + 2, bool)
    for e in events:
        if e["type"] == "routine_disruption":
            for d in range(e["start"] // spd, (e["end"] - 1) // spd + 1):
                disrupted[min(d, cfg.n_days + 1)] = True
    for d in range(-1, cfg.n_days):
        base = d * spd
        # walks
        for _ in range(rng.poisson(p["walks_per_day"])):
            s = base + int(rng.uniform(7.5, 19) * hour); L = int(rng.uniform(10, 40) * m)
            if 0 <= s < n: state[s:min(s + L, n)] = WALK
        # nap
        if rng.random() < p["nap_prob"]:
            s = base + int(rng.uniform(13, 16) * hour); L = int(rng.uniform(20, 60) * m)
            if 0 <= s < n: state[s:min(s + L, n)] = SLEEP
        # night (bed d -> wake d+1)
        dis = disrupted[max(d, 0)]
        bed = p["bedtime_h"] + rng.normal(0, 0.4) + (rng.uniform(1.5, 3) if dis else 0)
        wake = 24 + p["wake_h"] + rng.normal(0, 0.4)
        in_bed = base + int((bed - rng.uniform(10, 45) / 60) * hour)
        s_sleep = base + int(bed * hour); s_wake = base + int(wake * hour)
        out_bed = s_wake + int(rng.uniform(5, 40) * m)
        sl = lambda a, b: slice(max(a, 0), max(min(b, n), 0))
        state[sl(in_bed, s_sleep)] = AWAKE_IN_BED
        state[sl(s_sleep, s_wake)] = SLEEP
        state[sl(s_wake, out_bed)] = AWAKE_IN_BED
        n_aw = rng.integers(4, 9) if dis else rng.integers(0, 4)
        for _ in range(n_aw):
            a = int(rng.uniform(s_sleep, s_wake)); L = int(rng.uniform(5, 25) * m)
            state[sl(a, a + L)] = AWAKE_IN_BED
    return state


def simulate_truth(rng, p, cfg, state, events, spd, n):
    hour = spd / 24
    tod = (np.arange(n) % spd) / hour                         # hour of day
    day = np.arange(n) // spd
    circ = 3.0 * np.cos(2 * np.pi * (tod - 16) / 24)
    day_off_hr = rng.normal(0, p["hr_day_sd"], cfg.n_days + 1)[day]
    day_off_sp = rng.normal(0, 0.3, cfg.n_days + 1)[day]
    off = np.select([state == SLEEP, state == AWAKE_IN_BED, state == LIGHT, state == WALK],
                    [-p["hr_sleep_drop"], -0.3 * p["hr_sleep_drop"], p["hr_light_gain"], p["hr_walk_gain"]], 0.0)
    alpha = min(1.0, 0.35 * 60 / cfg.interval_s)
    hr = lowpass(p["hr_rest"] + circ + day_off_hr + off, alpha) + ar1(rng, n, 0.9, p["hr_ar_sd"])
    sp_off = np.select([state == SLEEP, state == WALK], [-p["spo2_sleep_drop"], -p["spo2_exertion_drop"]], 0.0)
    spo2 = lowpass(p["spo2_base"] + day_off_sp + sp_off, alpha * 0.6) + ar1(rng, n, 0.95, 0.4)
    # benign brief nocturnal dips in lung group (normal variation, NOT events)
    if p["chronic_lung"]:
        sleep_idx = np.flatnonzero(state == SLEEP)
        for a in rng.choice(sleep_idx, size=min(len(sleep_idx), cfg.n_days * 2), replace=False) if len(sleep_idx) else []:
            L = int(rng.uniform(1, 3) * hour / 60) + 1
            spo2[a:a + L] -= rng.uniform(2, 4)
    event_id = np.full(n, -1, np.int32)
    resting = np.isin(state, [SLEEP, AWAKE_IN_BED, REST])
    for i, e in enumerate(events):
        prof = ramp_profile(n, e["start"], e["onset"], e["end"], e["recovery"])
        t = e["type"]
        if t == "hypoxemia_sustained":
            spo2 -= e["magnitude"] * prof; hr += rng.uniform(5, 15) * prof
        elif t == "resting_tachycardia":
            hr += e["magnitude"] * prof * np.where(resting, 1.0, 0.5); spo2 -= rng.uniform(0, 1.5) * prof
        elif t == "bradycardia":
            hr -= e["magnitude"] * prof
        elif t == "gradual_hr_drift":
            hr += e["magnitude"] * prof
        elif t == "gradual_spo2_decline":
            spo2 -= e["magnitude"] * prof
        if t != "routine_disruption":
            event_id[prof > 0] = i
        else:
            event_id[e["start"]:e["end"]] = i
    hr = np.clip(hr, 35, 180)
    spo2 = np.clip(spo2, 70, 100)
    return hr, spo2, event_id


# ----------------------------------------------------------------------------- sensor
def simulate_device(rng, p, cfg, state, hr_true, sp_true, spd, n):
    hour = spd / 24
    m = hour / 60
    art = np.zeros(n, np.int8)
    art_log = []
    # movement (dynamic acceleration magnitude, g)
    acc_mean = np.select([state == SLEEP, state == AWAKE_IN_BED, state == REST, state == LIGHT, state == WALK],
                         [0.004, 0.008, 0.03, 0.12, 0.35])
    accel = acc_mean * rng.gamma(4, 0.25, n)
    sleep_idx = np.flatnonzero(state == SLEEP)
    if len(sleep_idx):
        bursts = rng.choice(sleep_idx, size=len(sleep_idx) // int(30 * m + 1), replace=False)
        accel[bursts] += rng.uniform(0.05, 0.15, len(bursts))

    worn = np.ones(n, bool)
    # charging removal (daytime) + occasional overnight removal
    for d in range(cfg.n_days):
        if rng.random() < p["charge_prob"]:
            s = d * spd + int(rng.uniform(8, 20) * hour); L = int(rng.uniform(30, 90) * m)
            worn[s:min(s + L, n)] = False
            art_log.append(("off_wrist", s, min(s + L, n)))
        if rng.random() < p["skip_day_prob"]:
            s = d * spd + int(rng.uniform(0, 10) * hour); L = int(rng.uniform(10, 24) * hour)
            worn[s:min(s + L, n)] = False
            art_log.append(("off_wrist", s, min(s + L, n)))
        if rng.random() < p["night_removal_prob"]:
            s = d * spd + int((p["bedtime_h"] - 0.2) * hour); L = int(rng.uniform(4, 9) * hour)
            worn[s:min(s + L, n)] = False
            art_log.append(("off_wrist", s, min(s + L, n)))

    act = np.isin(state, [LIGHT, WALK])
    hr = hr_true + rng.normal(0, p["hr_noise"], n) * np.where(act, cfg.activity_hr_noise_factor, 1.0)
    sp = sp_true + p["spo2_bias"] + rng.normal(0, p["spo2_noise"], n)
    # skin-tone dependent overestimation at lower saturation (documented assumption)
    sp += cfg.skin_tone_bias_max * (p["fitzpatrick"] - 1) / 5 * np.clip((96 - sp_true) / 6, 0, 1)
    qual = rng.normal(85, 6, n)

    # motion artefacts: probability rises with movement
    p_mot = np.clip(accel * 1.2 * cfg.motion_artefact_scale, 0, 0.8)
    mot = (rng.random(n) < p_mot) & worn
    art[mot] = ART_MOTION
    lock = rng.random(n) < 0.5
    hr[mot & lock] = rng.uniform(95, 125, (mot & lock).sum())             # cadence lock
    hr[mot & ~lock] += rng.normal(0, 15, (mot & ~lock).sum())
    sp_drop = mot & (rng.random(n) < 0.6)
    sp[sp_drop] = np.nan                                                    # device rejects
    low = mot & ~sp_drop
    sp[low] -= rng.uniform(2, 8, low.sum())
    qual[mot] -= rng.uniform(10, 45, mot.sum())

    # poor contact episodes (spurious low SpO2)
    n_ep = rng.poisson(p["loose_band"] * cfg.contact_episodes_per_day_max * cfg.n_days)
    for _ in range(n_ep):
        s = int(rng.uniform(0, n)); L = int(rng.uniform(5, 60) * m) + 1
        e = min(s + L, n)
        art_log.append(("poor_contact", s, e))
        sl = slice(s, e)
        art[sl] = np.where(worn[sl], ART_CONTACT, art[sl])
        sp[sl] -= rng.uniform(3, 12) + rng.normal(0, 2, e - s)
        hr[sl] += rng.normal(0, 8, e - s)
        qual[sl] -= rng.uniform(5, 40)                                      # quality only partly reflects it
    for d in range(cfg.n_days):
        if rng.random() < cfg.p_long_contact_night * (0.5 + p["loose_band"]):
            s = d * spd + int((p["bedtime_h"] + rng.uniform(0.5, 3)) * hour)
            e = min(s + int(rng.uniform(2, 4) * hour), n)
            if s >= n: continue
            art_log.append(("poor_contact_long", s, e))
            art[s:e] = np.where(worn[s:e], ART_CONTACT, art[s:e])
            sp[s:e] -= rng.uniform(3, 8) + rng.normal(0, 1.5, e - s)
            qual[s:e] -= rng.uniform(0, 25)

    # stuck readings
    for _ in range(rng.poisson(cfg.stuck_per_day * cfg.n_days)):
        s = int(rng.uniform(1, n)); e = min(s + int(rng.uniform(10, 40) * m), n)
        hr[s:e] = hr[s - 1]; sp[s:e] = sp[s - 1]
        art[s:e] = ART_STUCK; art_log.append(("stuck", s, e))

    # off-wrist: band flag detects most episodes; undetected ones emit junk or nothing
    off_flag = np.zeros(n, bool)
    art[~worn] = ART_OFFWRIST
    accel[~worn] = rng.gamma(2, 0.001, (~worn).sum())  # lying on a table: very still
    for kind, s, e in [a for a in art_log if a[0] == "off_wrist"]:
        if rng.random() < cfg.offwrist_detect_prob:
            off_flag[s:e] = True
            hr[s:e] = np.nan; sp[s:e] = np.nan; qual[s:e] = 0
        else:
            junk = rng.random(e - s) < 0.5
            hr[s:e] = np.where(junk, rng.uniform(40, 140, e - s), np.nan)
            sp[s:e] = np.where(junk, rng.uniform(75, 100, e - s), np.nan)
            qual[s:e] = rng.uniform(0, 60, e - s)

    hr = np.where((hr < 30) | (hr > 220), np.nan, np.round(hr))
    sp = np.where(sp < 70, np.nan, np.round(np.minimum(sp, 100)))
    qual = np.clip(np.round(qual), 0, 100)
    return hr, sp, accel.round(4), qual, off_flag, worn, art, art_log


def simulate_connectivity(rng, p, cfg, ts, spd, n):
    """Returns indices of rows delivered (with duplicates) and their received_at."""
    hour = spd / 24
    pk = int(cfg.packet_minutes * 60 / cfg.interval_s)
    n_pk = int(np.ceil(n / pk))
    pk_end = ts[np.minimum((np.arange(n_pk) + 1) * pk - 1, n - 1)]
    recv = pk_end + pd.to_timedelta(rng.uniform(5, 120, n_pk), "s").to_numpy()
    keep = rng.random(n_pk) >= p["packet_loss"]
    outages = []
    for _ in range(rng.poisson(cfg.outages_per_week * cfg.n_days / 7)):
        s = int(rng.uniform(0, n_pk)); L = int(rng.uniform(1, 30) * hour / pk) + 1
        e = min(s + L, n_pk)
        reconnect = pk_end[e - 1] + np.timedelta64(int(rng.uniform(60, 900)), "s")
        buf = int(cfg.buffer_hours * hour / pk)
        lost_before = max(s, e - buf)
        keep[s:lost_before] = False                      # buffer overflow: oldest data lost
        recv[lost_before:e] = reconnect                  # backlog uploaded at reconnect
        outages.append((s * pk, min(e * pk, n), int(lost_before - s) * pk))
    dup = keep & (rng.random(n_pk) < cfg.duplicate_packet_prob)
    pk_ids = np.concatenate([np.flatnonzero(keep), np.flatnonzero(dup)])
    pk_recv = np.concatenate([recv[keep], recv[dup] + np.timedelta64(int(rng.uniform(30, 600)), "s")])
    rows, rrecv = [], []
    for k, r in zip(pk_ids, pk_recv):
        idx = np.arange(k * pk, min((k + 1) * pk, n))
        rows.append(idx); rrecv.append(np.full(len(idx), r))
    return np.concatenate(rows), np.concatenate(rrecv), outages


# ----------------------------------------------------------------------------- cohort
def generate(cfg: Config, out: Path):
    out.mkdir(parents=True, exist_ok=True)
    master = np.random.default_rng(cfg.seed)
    spd = int(86400 / cfg.interval_s)
    n = cfg.n_days * spd
    dev_frames, truth_frames, ev_rows, art_rows, persons = [], [], [], [], []
    for i in range(cfg.n_persons):
        rng = np.random.default_rng(master.integers(2 ** 63))
        pid = f"{cfg.id_prefix or ('S' if cfg.profile == 'shifted' else 'P')}{i:03d}"
        p = draw_person(rng, pid, cfg)
        t0 = np.datetime64(cfg.start_date) + np.timedelta64(p["start_offset_days"], "D")
        ts = t0 + np.arange(n) * np.timedelta64(cfg.interval_s, "s")
        events = draw_events(rng, p, cfg, spd, n)
        state = simulate_states(rng, p, cfg, events, spd, n)
        hr_t, sp_t, ev_id = simulate_truth(rng, p, cfg, state, events, spd, n)
        hr, sp, acc, q, off, worn, art, art_log = simulate_device(rng, p, cfg, state, hr_t, sp_t, spd, n)
        rows, recv, outages = simulate_connectivity(rng, p, cfg, ts, spd, n)

        dev = pd.DataFrame({"person_id": pid, "ts": ts[rows], "received_at": recv,
                            "hr": hr[rows].astype("float32"), "spo2": sp[rows].astype("float32"),
                            "accel_mag": acc[rows].astype("float32"), "quality": q[rows].astype("float32"),
                            "off_wrist_flag": off[rows]})
        dev_frames.append(dev.sort_values(["received_at", "ts"], kind="stable"))
        delivered = np.zeros(n, bool); delivered[rows] = True
        truth_frames.append(pd.DataFrame({
            "person_id": pid, "ts": ts, "true_hr": hr_t.astype("float32"), "true_spo2": sp_t.astype("float32"),
            "state": pd.Categorical.from_codes(state, list(STATE_NAMES.values())),
            "worn": worn, "artefact": pd.Categorical.from_codes(art, list(ART_NAMES.values())),
            "event_idx": ev_id, "delivered": delivered}))
        for j, e in enumerate(events):
            ev_rows.append({"event_id": f"{pid}-E{j}", "person_id": pid, "event_idx": j, "type": e["type"],
                            "start": ts[e["start"]], "full_effect": ts[min(e["start"] + e["onset"], n - 1)],
                            "end": ts[e["end"] - 1], "magnitude": round(e["magnitude"], 2),
                            "in_calibration": e["in_calibration"],
                            "physiological": e["type"] != "routine_disruption"})
        for kind, s, e in art_log:
            art_rows.append({"person_id": pid, "kind": kind, "start": ts[s], "end": ts[e - 1]})
        for s, e, lost in outages:
            art_rows.append({"person_id": pid, "kind": "connectivity_outage", "start": ts[s],
                             "end": ts[e - 1], "rows_lost_to_buffer": lost})
        persons.append({**p, "start": str(t0)})
        print(f"  {pid}: {len(dev):,} rows delivered, {len(events)} events", flush=True)

    pd.concat(dev_frames, ignore_index=True).to_parquet(out / "device_input.parquet", index=False)
    pd.concat(truth_frames, ignore_index=True).to_parquet(out / "truth_minute.parquet", index=False)
    pd.DataFrame(ev_rows).to_csv(out / "truth_events.csv", index=False)
    pd.DataFrame(art_rows).to_csv(out / "truth_artefacts.csv", index=False)
    pd.DataFrame(persons).to_csv(out / "persons.csv", index=False)
    (out / "config.json").write_text(json.dumps({"version": VERSION, **asdict(cfg)}, indent=2, default=str))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--profile", choices=["default", "shifted"], default="default")
    ap.add_argument("--n", type=int); ap.add_argument("--days", type=int)
    ap.add_argument("--interval", type=int); ap.add_argument("--seed", type=int)
    ap.add_argument("--out", required=True)
    ap.add_argument("--prefix", default="")
    ap.add_argument("--config-json", help="overrides, e.g. calibrate.py's suggested_config.json (keys starting with _ are ignored)")
    a = ap.parse_args()
    cfg = Config() if a.profile == "default" else shifted_config()
    if a.config_json:
        for k, v in json.loads(Path(a.config_json).read_text()).items():
            if k.startswith("_"):
                continue
            if not hasattr(cfg, k):
                raise SystemExit(f"unknown Config field in {a.config_json}: {k}")
            setattr(cfg, k, tuple(v) if isinstance(v, list) else v)
    cfg.id_prefix = a.prefix
    for k, v in {"n_persons": a.n, "n_days": a.days, "interval_s": a.interval, "seed": a.seed}.items():
        if v is not None: setattr(cfg, k, v)
    generate(cfg, Path(a.out))


if __name__ == "__main__":
    main()

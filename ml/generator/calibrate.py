"""Calibrate the simulator (wristsim) against band data.

Input is the device schema only, exactly what a real band gives (ml/tools/ingest_real.py writes it):
  person_id, ts (local, naive), received_at, hr, spo2, accel_mag, quality, off_wrist_flag
Nothing hidden is used for the estimates. With --truth (a simulated cohort's persons.csv and
config.json) it also scores how well the known parameters are recovered, against acceptance limits
fixed in ACCEPT below before any result was seen.

Outputs in --out: report.md, estimates_person.csv, suggested_config.json (feed it back with
`wristsim.py --config-json`), and figures.

  python generator/calibrate.py --input data/main/device_input.parquet --truth data/main --out reports/calibration_main
  python generator/calibrate.py --input data/pilot/device_input.parquet --out reports/calibration_pilot
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from scipy.stats import spearmanr  # noqa: E402

STILL_G = 0.015
Q_OK = 70
PACKET_MIN = 5

# Acceptance limits, fixed before the first run (2026-12-04). person: (kind, limit); cohort: relative tolerance.
ACCEPT = {
    "hr_rest": ("mae", 3.0),            # bpm
    "hr_sleep_drop": ("mae", 3.0),      # bpm
    "spo2_rest": ("mae", 1.0),          # points; truth = spo2_base + spo2_bias (not separable without a reference oximeter)
    "bedtime_h": ("mae", 0.75),         # hours
    "wake_h": ("mae", 0.75),
    "packet_loss": ("mae", 0.005),      # share of 5-min packets
    "hr_noise": ("spearman", 0.6),      # rank agreement only: minute-to-minute change also contains real variation
}
ACCEPT_COHORT = {"outages_per_week": 0.30, "stuck_per_day": 0.40, "packet_loss_mean": 0.25}


def md(df: pd.DataFrame) -> str:
    rows = [list(df.columns)] + df.astype(str).values.tolist()
    return "\n".join(["| " + " | ".join(map(str, rows[0])) + " |", "|" + "---|" * len(rows[0])] + ["| " + " | ".join(r) + " |" for r in rows[1:]])


def _clock(ts: pd.Series) -> np.ndarray:
    return (ts.dt.hour + ts.dt.minute / 60).to_numpy()


def estimate_person(d: pd.DataFrame) -> dict:
    d = d.sort_values("ts")
    dup = d.duplicated("ts")
    n_dup = int(dup.sum())
    d = d[~dup]
    h = _clock(d.ts)
    worn = ~d.off_wrist_flag.to_numpy()
    good = worn & (d.quality.to_numpy() >= Q_OK)
    still = d.accel_mag.to_numpy() < STILL_G
    hr, sp = d.hr.to_numpy(float), d.spo2.to_numpy(float)
    day_rest = good & still & (h >= 10) & (h < 20)
    night = good & still & (h >= 1) & (h < 5)
    out = {"person_id": d.person_id.iloc[0], "days": (d.ts.max() - d.ts.min()).total_seconds() / 86400}
    out["hr_rest"] = float(np.nanmedian(hr[day_rest])) if day_rest.sum() > 30 else np.nan
    hr_night = float(np.nanmedian(hr[night])) if night.sum() > 30 else np.nan
    out["hr_sleep_drop"] = out["hr_rest"] - hr_night
    out["spo2_rest"] = float(np.nanmedian(sp[day_rest])) if day_rest.sum() > 30 else np.nan
    # noise index: robust SD of minute-to-minute HR change while still at night
    dh = np.diff(hr)[night[1:] & night[:-1]]
    out["hr_noise"] = float(1.4826 * np.nanmedian(np.abs(dh - np.nanmedian(dh))) / np.sqrt(2)) if len(dh) > 30 else np.nan
    # sleep timing from the share of still minutes at each minute of the day
    mod = (d.ts.dt.hour * 60 + d.ts.dt.minute).to_numpy()
    sh = pd.Series(still & worn).groupby(mod).mean().reindex(range(1440)).interpolate(limit_direction="both")
    sh = sh.rolling(31, center=True, min_periods=1).mean().to_numpy()
    eve = np.r_[np.arange(18 * 60, 1440), np.arange(0, 3 * 60)]
    on = next((m for m in eve if sh[m] >= 0.5), np.nan)
    out["bedtime_h"] = np.nan if np.isnan(on) else (on / 60 if on >= 12 * 60 else on / 60 + 24)
    morn = np.arange(3 * 60, 12 * 60)
    off = next((m for m in morn if sh[m] < 0.5), np.nan)
    out["wake_h"] = np.nan if np.isnan(off) else off / 60
    # connectivity: isolated single-packet gaps = packet loss; backlog uploads = outages
    t = d.ts.to_numpy()
    pk = (t - t.min()) // np.timedelta64(PACKET_MIN, "m")
    have = np.zeros(int(pk.max()) + 1, bool)
    have[pk.astype(int)] = True
    single = have[:-2] & ~have[1:-1] & have[2:]
    out["packet_loss"] = float(single.sum() / max(have[1:-1].sum() + single.sum(), 1))
    delay = (d.received_at - d.ts).dt.total_seconds().to_numpy()
    backlog = d.received_at[delay > 3600].drop_duplicates()
    out["outages_per_week"] = float(len(backlog.dt.floor("10min").unique()) / max(out["days"], 1) * 7)
    out["dup_packets_share"] = n_dup / max(len(d), 1)
    # stuck: >= 10 identical consecutive (hr, spo2) minutes, worn, normal quality, not still at night
    same = (np.diff(hr) == 0) & (np.diff(sp) == 0) & good[1:]
    run_id = np.cumsum(np.r_[True, ~same])
    lens = pd.Series(np.r_[False, same]).groupby(run_id).sum().to_numpy()
    out["stuck_per_day"] = float((lens >= 9).sum() / max(out["days"], 1))
    out["offwrist_share"] = float((~worn).mean())
    out["quality_p50"] = float(np.nanmedian(d.quality[worn]))
    return out


def suggested_config(est: pd.DataFrame) -> dict:
    q = lambda c, a, b: [round(float(est[c].quantile(a)), 4), round(float(est[c].quantile(b)), 4)]  # noqa: E731
    return {
        "_note": "Fitted by generator/calibrate.py from band data only. Person-level physiology is reported as a distribution; "
                 "the generator's own draws are not overwritten automatically. Review before use.",
        "packet_loss_range": q("packet_loss", 0.05, 0.95),
        "outages_per_week": round(float(est.outages_per_week.median()), 2),
        "stuck_per_day": round(float(est.stuck_per_day.mean()), 3),
        "duplicate_packet_prob": round(float(est.dup_packets_share.mean()) * PACKET_MIN, 4),
        "_person_distributions": {c: {"median": round(float(est[c].median()), 2), "p10": round(float(est[c].quantile(0.1)), 2),
                                      "p90": round(float(est[c].quantile(0.9)), 2)}
                                  for c in ("hr_rest", "hr_sleep_drop", "spo2_rest", "bedtime_h", "wake_h", "hr_noise", "offwrist_share", "quality_p50")},
    }


def score(est: pd.DataFrame, truth_dir: Path) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    p = pd.read_csv(truth_dir / "persons.csv").set_index("person_id")
    cfg = json.loads((truth_dir / "config.json").read_text())
    t = pd.DataFrame({"hr_rest": p.hr_rest, "hr_sleep_drop": p.hr_sleep_drop, "spo2_rest": p.spo2_base + p.spo2_bias,
                      "bedtime_h": np.where(p.bedtime_h < 12, p.bedtime_h + 24, p.bedtime_h), "wake_h": p.wake_h,
                      "packet_loss": p.packet_loss, "hr_noise": p.hr_noise})
    e = est.set_index("person_id").reindex(t.index)
    rows = []
    for k, (kind, lim) in ACCEPT.items():
        ok = e[k].notna()
        err = e[k][ok] - t[k][ok]
        rho = float(spearmanr(e[k][ok], t[k][ok]).statistic)
        val = float(err.abs().mean()) if kind == "mae" else rho
        rows.append({"parameter": k, "n": int(ok.sum()), "bias": round(float(err.mean()), 3), "mae": round(float(err.abs().mean()), 3),
                     "spearman": round(rho, 3), "criterion": f"{kind} {'<=' if kind == 'mae' else '>='} {lim}",
                     "pass": bool(val <= lim if kind == "mae" else val >= lim)})
    pl_true = float(np.mean(cfg["packet_loss_range"]))
    coh = [("outages_per_week", float(est.outages_per_week.median()), cfg["outages_per_week"]),
           ("stuck_per_day", float(est.stuck_per_day.mean()), cfg["stuck_per_day"]),
           ("packet_loss_mean", float(est.packet_loss.mean()), pl_true)]
    crows = [{"parameter": k, "estimate": round(v, 4), "config": tr, "rel_error": round(abs(v - tr) / tr, 3),
              "criterion": f"rel err <= {ACCEPT_COHORT[k]}", "pass": abs(v - tr) / tr <= ACCEPT_COHORT[k]} for k, v, tr in coh]
    return pd.DataFrame(rows), pd.DataFrame(crows), t


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--truth", help="simulated cohort folder (persons.csv, config.json) to score recovery")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    dev = pd.read_parquet(a.input)
    est = pd.DataFrame([estimate_person(g) for _, g in dev.groupby("person_id", sort=True)])
    est.round(4).to_csv(out / "estimates_person.csv", index=False)
    sug = suggested_config(est)
    (out / "suggested_config.json").write_text(json.dumps(sug, indent=1))
    lines = [f"# Simulator calibration: `{a.input}`", "", f"{len(est)} people, {est.days.sum():.0f} person-days. Estimates use band data only.", ""]
    if a.truth:
        rec, coh, t = score(est, Path(a.truth))
        rec.to_csv(out / "recovery_person.csv", index=False); coh.to_csv(out / "recovery_cohort.csv", index=False)
        lines += ["## Recovery of known parameters", "", md(rec), "", md(coh), "",
                  f"**{int(rec['pass'].sum() + coh['pass'].sum())}/{len(rec) + len(coh)} criteria pass.**", ""]
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        ks = list(ACCEPT)
        fig, axes = plt.subplots(2, 4, figsize=(13, 6.2))
        e = est.set_index("person_id").reindex(t.index)
        for ax, k in zip(axes.flat, ks):
            ax.scatter(t[k], e[k], s=10, alpha=0.7, color="#c4626f")
            lo, hi = np.nanmin([t[k].min(), e[k].min()]), np.nanmax([t[k].max(), e[k].max()])
            ax.plot([lo, hi], [lo, hi], color="#999", lw=0.8)
            r = rec.set_index("parameter").loc[k]
            ax.set_title(f"{k} ({'pass' if r['pass'] else 'FAIL'})", fontsize=9, color="#3d7a5f" if r["pass"] else "#b3261e")
            ax.set_xlabel("true", fontsize=8); ax.set_ylabel("estimated", fontsize=8); ax.tick_params(labelsize=7)
        ax = axes.flat[-1]
        ax.bar(coh.parameter, coh.rel_error, color=["#3d7a5f" if p else "#b3261e" for p in coh["pass"]])
        ax.set_title("cohort-level relative error", fontsize=9); ax.tick_params(axis="x", labelsize=7, rotation=20)
        fig.suptitle(f"Parameter recovery: {Path(a.truth).name}", fontsize=10); fig.tight_layout()
        fig.savefig(out / "recovery.png", dpi=120); plt.close(fig)
        lines += ["![recovery](recovery.png)", ""]
    lines += ["## Suggested generator settings", "", "```json", json.dumps(sug, indent=1), "```", ""]
    (out / "report.md").write_text("\n".join(lines), encoding="utf8")
    print("\n".join(lines[:40]))


if __name__ == "__main__":
    main()

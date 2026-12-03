"""calibrate.py must recover known simulator parameters from band data alone, on the default and
the shifted profile, and tell the two apart. Small cohorts so it runs in CI; the full-size runs
(100 + 40 people) are in reports/calibration_*/report.md."""
import subprocess
import sys
from pathlib import Path

import pandas as pd
import pytest

GEN = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(GEN))
import calibrate as C  # noqa: E402


@pytest.fixture(scope="module")
def cohorts(tmp_path_factory):
    out = {}
    for prof, seed in (("default", 4242), ("shifted", 4343)):
        d = tmp_path_factory.mktemp(prof)
        subprocess.run([sys.executable, str(GEN / "wristsim.py"), "--profile", prof, "--n", "8", "--days", "28",
                        "--seed", str(seed), "--out", str(d)], check=True, capture_output=True)
        dev = pd.read_parquet(d / "device_input.parquet")
        est = pd.DataFrame([C.estimate_person(g) for _, g in dev.groupby("person_id")])
        out[prof] = (d, est)
    return out


@pytest.mark.parametrize("prof", ["default", "shifted"])
def test_recovers_person_parameters(cohorts, prof):
    d, est = cohorts[prof]
    rec, _, _ = C.score(est, d)
    r = rec.set_index("parameter")
    for k in ("hr_rest", "spo2_rest", "bedtime_h", "wake_h", "packet_loss", "hr_noise"):
        assert r.loc[k, "pass"], f"{prof}: {k} {r.loc[k].to_dict()}"
    # known limitation, kept visible: the night-day HR difference includes the daily rhythm
    assert r.loc["hr_sleep_drop", "spearman"] > 0.7


def test_tells_default_and_shifted_apart(cohorts):
    a, b = cohorts["default"][1], cohorts["shifted"][1]
    assert b.packet_loss.mean() > a.packet_loss.mean()
    assert b.outages_per_week.median() > a.outages_per_week.median()


def test_suggested_config_round_trips_into_generator(cohorts, tmp_path):
    import json
    cfg = C.suggested_config(cohorts["shifted"][1])
    p = tmp_path / "cfg.json"
    p.write_text(json.dumps(cfg))
    subprocess.run([sys.executable, str(GEN / "wristsim.py"), "--n", "1", "--days", "3", "--seed", "1",
                    "--config-json", str(p), "--out", str(tmp_path / "o")], check=True, capture_output=True)
    got = json.loads((tmp_path / "o" / "config.json").read_text())
    assert got["packet_loss_range"] == cfg["packet_loss_range"] and got["outages_per_week"] == cfg["outages_per_week"]

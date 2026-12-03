"""Peak-memory probe for the detector service under a realistic load.

Simulates what production does: one backfill assessment over a long history, then the
15-minute job re-assessing the same person with 15 more minutes of data. Reports the
process's peak resident memory (Linux: ru_maxrss; Windows: peak working set).

  python tools/memprobe.py --days 42 --days 56
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ML = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ML / "service"))


def peak_mb() -> float:
    try:
        import resource  # Linux / macOS
        r = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        return r / 1024 if sys.platform != "darwin" else r / 1024 / 1024
    except ImportError:
        import psutil
        return psutil.Process().memory_info().peak_wset / 2 ** 20


def rss_mb() -> float:
    import psutil
    return psutil.Process().memory_info().rss / 2 ** 20


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, action="append")
    ap.add_argument("--seed", type=int, default=99)
    a = ap.parse_args()
    days_list = a.days or [42, 56]
    import pandas as pd
    import app as service  # loads torch + model lazily
    import inference
    t0 = time.perf_counter()
    service.check_reproduces()
    report = {"after_model_load_mb": round(rss_mb(), 1), "model_load_s": round(time.perf_counter() - t0, 1), "runs": []}
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)
        r = subprocess.run([sys.executable, str(ML / "generator" / "wristsim.py"), "--n", "1", "--days", str(max(days_list)),
                            "--seed", str(a.seed), "--out", str(out)], capture_output=True, text=True)
        assert r.returncode == 0, r.stderr[-1000:]
        full = pd.read_parquet(out / "device_input.parquet").sort_values("ts").drop_duplicates("ts")
    for d in days_list:
        dev = full[full.ts < full.ts.min() + pd.Timedelta(days=d)]
        cols = dev[inference.INPUT_COLUMNS].reset_index(drop=True)
        t = time.perf_counter()
        res = inference.assess(cols.iloc[:-15], 1, 330)       # backfill (everything but the last 15 min)
        t_back = time.perf_counter() - t
        t = time.perf_counter()
        inference.assess(cols, 1, 330)                         # the 15-minute job, one tick later
        t_job = time.perf_counter() - t
        report["runs"].append({"days": d, "rows": len(cols), "state": res["state"], "backfill_s": round(t_back, 1),
                               "job_s": round(t_job, 1), "peak_mb_so_far": round(peak_mb(), 1)})
    report["peak_mb"] = round(peak_mb(), 1)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()

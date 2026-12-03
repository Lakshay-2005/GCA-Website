"""Reference distributions for live drift monitoring (PIPELINE.md step 16).

Inputs: decile bins of the raw 1-minute band values of the 60 TRAIN people (main cohort).
Outputs: the frozen GRU's score distribution on the 20 VALIDATION people's monitoring windows.
The test people are not read. Writes backend/src/integrations/ml/reference-distribution.json,
which the backend's weekly drift job compares live data against with PSI.

  python tools/export_reference.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import torch

ML = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ML / "ml_pipeline"))
import dl  # noqa: E402
import evaluate as E  # noqa: E402

OUT = ML.parent / "backend" / "src" / "integrations" / "ml" / "reference-distribution.json"
SCORE_EDGES = [0, 0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 0.85, 0.95, 0.99, 1.0]
INPUTS = {"hr": "hr", "spo2": "spo2", "accel": "accel_mag", "quality": "quality"}


def bins(x: np.ndarray, edges: np.ndarray) -> list[float]:
    c, _ = np.histogram(np.clip(x, edges[0], edges[-1]), bins=edges)
    return (c / max(c.sum(), 1)).round(6).tolist()


def main():
    split = json.loads((ML / "ml_pipeline" / "split_persons.json").read_text())
    dev = pd.read_parquet(ML / "data/main/device_input.parquet", filters=[("person_id", "in", split["train"])])
    dev = dev[~dev.off_wrist_flag]
    ref = {"source": "wristsim v0.2.0 main cohort, 60 train people (inputs); 20 validation people (outputs)",
           "createdBy": "ml/tools/export_reference.py", "inputs": {}, "outputs": {}}
    for k, col in INPUTS.items():
        x = dev[col].dropna().to_numpy(float)
        edges = np.unique(np.quantile(x, np.linspace(0, 1, 11)))
        edges[0], edges[-1] = -1e9, 1e9   # open-ended outer bins
        ref["inputs"][k] = {"edges": edges.round(4).tolist(), "p": bins(x, edges), "missingShare": round(float(dev[col].isna().mean()), 4)}

    w = pd.read_parquet(ML / "data/processed/windows_main.parquet")
    w = w[w.person_id.isin(split["val"])]
    m = E.monitoring_frame(w)
    model = dl.CalibGRU(); model.load_state_dict(torch.load(ML / "models/gru.pt", map_location="cpu")); model.eval()
    sc = dl.scores_for_frame(model, dl.SeqData(w), m)
    for ch in ("hr", "spo2"):
        s = sc[ch][np.isfinite(sc[ch])]
        ref["outputs"][ch] = {"edges": SCORE_EDGES, "p": bins(s, np.array(SCORE_EDGES)), "n": int(len(s))}
    OUT.write_text(json.dumps(ref, indent=1))
    print("wrote", OUT.relative_to(ML.parent), {k: v["n"] for k, v in ref["outputs"].items()})


if __name__ == "__main__":
    main()

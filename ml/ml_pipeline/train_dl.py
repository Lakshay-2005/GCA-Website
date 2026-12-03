"""Train the sequence models on TRAIN people (main train split + extra synthetic training cohort).
Validation people are only scored, never trained on. Test people are never loaded.
Writes models/<name>.pt and data/processed/scores_val_<name>.parquet."""
import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
import torch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "ml_pipeline"))
import dl  # noqa: E402
import evaluate as E  # noqa: E402

OUT = ROOT / "data" / "processed"
MOD = ROOT / "models"
MOD.mkdir(exist_ok=True)
LOG = open(ROOT / "ml_pipeline" / "train_dl.log", "a")


def log(s):
    print(s, flush=True)
    LOG.write(s + "\n"); LOG.flush()


split = json.loads((ROOT / "ml_pipeline" / "split_persons.json").read_text())
w_main = pd.read_parquet(OUT / "windows_main.parquet")
w_tr = pd.concat([w_main[w_main.person_id.isin(split["train"])],
                  pd.read_parquet(OUT / "windows_train_extra.parquet")], ignore_index=True)
w_va = w_main[w_main.person_id.isin(split["val"])]
t0 = time.time()
D_tr, D_va = dl.SeqData(w_tr), dl.SeqData(w_va)
m_va = E.monitoring_frame(w_va)
log(f"data built in {time.time() - t0:.0f}s: train windows {len(w_tr):,}, people {w_tr.person_id.nunique()}")

which = sys.argv[1:] or ["gru", "transformer_pre"]
for name in which:
    torch.manual_seed(0)
    t0 = time.time()
    idx = D_tr.indices(stride=6)
    if name == "gru":
        model = dl.CalibGRU()
        dl.train_supervised(model, D_tr, idx, epochs=4, lr=2e-3, log=log)
    elif name.startswith("transformer"):
        model = dl.CalibTransformer()
        if name == "transformer_pre":
            pre_idx = D_tr.indices(monitoring_only=False, stride=12)
            log(f"[{name}] self-supervised pretraining on {len(pre_idx):,} unlabelled samples")
            dl.pretrain_masked(model, D_tr, pre_idx, epochs=1, log=log)
        dl.train_supervised(model, D_tr, idx, epochs=3, lr=1e-3, log=log)
    torch.save(model.state_dict(), MOD / f"{name}.pt")
    sc = dl.scores_for_frame(model, D_va, m_va)
    pd.DataFrame({"person_id": m_va.person_id, "win_end": m_va.win_end, "hr": sc["hr"], "spo2": sc["spo2"]}) \
        .to_parquet(OUT / f"scores_val_{name}.parquet", index=False)
    log(f"[{name}] trained on {len(idx):,} samples in {(time.time() - t0) / 60:.1f} min")
log("all done")

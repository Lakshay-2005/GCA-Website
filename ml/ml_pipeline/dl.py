"""Sequence models that compare the last 24 h against the person's own 14-day calibration.

Tokens
  calibration tokens (14): one per calibration day, per-context daily medians of HR / SpO2 +
                           daily usable fraction (raw-scale, population-normalised), so the model
                           sees the person's own 'usual' directly
  recent tokens (96):      the last 24 h of 15-min windows (deviation features, raw values,
                           quality, movement context, time of day, drift)
Models
  CalibTransformer  self-attention over [14 calibration tokens ; 96 recent tokens]; head on the
                    newest token -> logits (hr, spo2). Optional self-supervised pretraining by
                    masked-token reconstruction on unlabelled windows.
  CalibGRU          GRU over the 96 recent tokens + MLP over the flattened calibration tokens.
Everything is past-only: a sample at window i uses windows <= i of that person.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
import torch
import torch.nn as nn

torch.set_num_threads(2)
L_RECENT, L_CAL = 96, 14
CAL_CTX = ["night_still", "day_still", "rest", "active"]


def _n(x, c, s):
    return np.clip((x - c) / s, -6, 6)


def recent_features(w: pd.DataFrame) -> np.ndarray:
    f = lambda c: w[c].to_numpy(np.float32)
    cols = [
        np.clip(f("hr_z_anchor"), -10, 10) / 3, np.clip(f("spo2_z_anchor"), -10, 10) / 3,
        np.clip(f("hr_z_adapt"), -10, 10) / 3, np.clip(f("spo2_z_adapt"), -10, 10) / 3,
        _n(f("hr_med"), 70, 12), _n(f("spo2_med"), 95, 3), _n(f("spo2_min3"), 95, 3),
        _n(f("hr_p90") - f("hr_p10"), 5, 5), np.clip(f("accel_mean") * 5, 0, 5), f("quality_mean") / 100,
        f("hr_n") / 15, f("spo2_n") / 15, f("delivered_frac"), f("offwrist_frac"),
        f("ctx_active"), f("ctx_rest"), f("ctx_still"), f("tod_sin"), f("tod_cos"),
        _n(f("hr_drift_3d"), 0, 5), _n(f("spo2_drift_3d"), 0, 2), _n(f("hr_drift_7d"), 0, 5), _n(f("spo2_drift_7d"), 0, 2),
        f("spo2_scale") - 1, _n(f("hr_base_anchor"), 70, 12), _n(f("spo2_base_anchor"), 95, 3),
        np.isnan(f("hr_med")).astype(np.float32), np.isnan(f("spo2_med")).astype(np.float32),
    ]
    return np.nan_to_num(np.stack(cols, 1)).astype(np.float32)


N_RECENT = 28
N_CAL = len(CAL_CTX) * 2 + 1


def calibration_tokens(wp: pd.DataFrame) -> np.ndarray:
    """14 tokens from the person's last 14 calibration days."""
    cal_end = int(wp.cal_end_day.iloc[0])
    days = range(cal_end - L_CAL, cal_end)
    toks = np.zeros((L_CAL, N_CAL), np.float32)
    c = wp[wp.in_calibration]
    for i, d in enumerate(days):
        dd = c[c.day == d]
        row = []
        for ctx in CAL_CTX:
            x = dd[dd.ctx_key == ctx]
            row += [np.nan_to_num(_n(x.hr_med.median(), 70, 12)) if len(x) else 0.0,
                    np.nan_to_num(_n(x.spo2_med.median(), 95, 3)) if len(x) else 0.0]
        row.append((dd.hr_n >= 5).mean() if len(dd) else 0.0)
        toks[i] = row
    return toks


class SeqData:
    """Holds every person's token arrays; builds (cal, recent, y) batches by index."""

    def __init__(self, w: pd.DataFrame):
        w = w.sort_values(["person_id", "win_end"]).reset_index(drop=True)
        self.w = w
        self.R = recent_features(w)
        self.y = np.stack([w.get("y_hr", pd.Series(0, index=w.index)).to_numpy(np.float32),
                           w.get("y_spo2", pd.Series(0, index=w.index)).to_numpy(np.float32)], 1)
        self.pid_codes, self.pids = pd.factorize(w.person_id)
        self.start = np.r_[0, np.flatnonzero(np.diff(self.pid_codes)) + 1]
        self.C = np.stack([calibration_tokens(w.iloc[a:b]) for a, b in
                           zip(self.start, np.r_[self.start[1:], len(w)])])

    def indices(self, monitoring_only=True, stride=1, require_data=True):
        ok = np.ones(len(self.w), bool)
        if monitoring_only:
            ok &= ~self.w.in_calibration.to_numpy()
        if require_data:
            ok &= (self.w.ctx != "none").to_numpy()
        pos = np.arange(len(self.w)) - self.start[self.pid_codes]
        ok &= pos >= L_RECENT - 1
        idx = np.flatnonzero(ok)
        return idx[::stride]

    def batch(self, idx):
        offs = np.arange(-L_RECENT + 1, 1)
        rec = self.R[idx[:, None] + offs[None, :]]
        cal = self.C[self.pid_codes[idx]]
        return torch.from_numpy(cal), torch.from_numpy(rec), torch.from_numpy(self.y[idx])


class CalibTransformer(nn.Module):
    def __init__(self, d=48, heads=4, layers=2, ff=96, drop=0.1):
        super().__init__()
        self.emb_r = nn.Linear(N_RECENT, d)
        self.emb_c = nn.Linear(N_CAL, d)
        self.pos_r = nn.Parameter(torch.randn(L_RECENT, d) * 0.02)
        self.pos_c = nn.Parameter(torch.randn(L_CAL, d) * 0.02)
        self.mask_tok = nn.Parameter(torch.zeros(d))
        enc = nn.TransformerEncoderLayer(d, heads, ff, drop, batch_first=True, norm_first=True)
        self.enc = nn.TransformerEncoder(enc, layers)
        self.head = nn.Sequential(nn.LayerNorm(d), nn.Linear(d, 2))
        self.recon = nn.Linear(d, N_RECENT)

    def encode(self, cal, rec, mask=None):
        r = self.emb_r(rec)
        if mask is not None:
            r = torch.where(mask[..., None], self.mask_tok.expand_as(r), r)
        x = torch.cat([self.emb_c(cal) + self.pos_c, r + self.pos_r], 1)
        return self.enc(x)

    def forward(self, cal, rec):
        return self.head(self.encode(cal, rec)[:, -1])

    def reconstruct(self, cal, rec, mask):
        return self.recon(self.encode(cal, rec, mask)[:, L_CAL:])


class CalibGRU(nn.Module):
    def __init__(self, h=64):
        super().__init__()
        self.gru = nn.GRU(N_RECENT, h, batch_first=True)
        self.cal = nn.Sequential(nn.Flatten(), nn.Linear(L_CAL * N_CAL, 32), nn.ReLU())
        self.head = nn.Sequential(nn.Linear(h + 32, 32), nn.ReLU(), nn.Linear(32, 2))

    def forward(self, cal, rec):
        _, hN = self.gru(rec)
        return self.head(torch.cat([hN[-1], self.cal(cal)], 1))


def pretrain_masked(model, data: SeqData, idx, epochs=1, bs=256, lr=2e-3, p_mask=0.15, seed=0, log=print):
    """Self-supervised: hide 15% of recent tokens, reconstruct their features (no labels)."""
    g = torch.Generator().manual_seed(seed)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    rng = np.random.default_rng(seed)
    model.train()
    for ep in range(epochs):
        tot = 0.0
        perm = rng.permutation(idx)
        for k in range(0, len(perm), bs):
            cal, rec, _ = data.batch(perm[k:k + bs])
            mask = torch.rand(rec.shape[:2], generator=g) < p_mask
            out = model.reconstruct(cal, rec, mask)
            loss = ((out - rec) ** 2)[mask].mean()
            opt.zero_grad(); loss.backward(); opt.step()
            tot += loss.item()
        log(f"  pretrain epoch {ep}: recon mse {tot / max(1, len(perm) // bs):.4f}")
    return model


def train_supervised(model, data: SeqData, idx, epochs=3, bs=256, lr=1e-3, seed=0, log=print):
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    pos = data.y[idx].mean(0)
    loss_fn = nn.BCEWithLogitsLoss(pos_weight=torch.tensor((1 - pos) / np.maximum(pos, 1e-3)))
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=lr, total_steps=epochs * int(np.ceil(len(idx) / bs)))
    for ep in range(epochs):
        model.train()
        tot = 0.0
        perm = rng.permutation(idx)
        for k in range(0, len(perm), bs):
            cal, rec, y = data.batch(perm[k:k + bs])
            loss = loss_fn(model(cal, rec), y)
            opt.zero_grad(); loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step(); sched.step()
            tot += loss.item()
        log(f"  epoch {ep}: loss {tot / max(1, len(perm) // bs):.4f}")
    return model


@torch.no_grad()
def predict(model, data: SeqData, idx, bs=1024):
    model.eval()
    out = np.zeros((len(idx), 2), np.float32)
    for k in range(0, len(idx), bs):
        cal, rec, _ = data.batch(idx[k:k + bs])
        out[k:k + bs] = torch.sigmoid(model(cal, rec)).numpy()
    return out


def scores_for_frame(model, data: SeqData, m: pd.DataFrame):
    """Scores aligned to evaluate.monitoring_frame m (NaN where no data)."""
    idx = data.indices(monitoring_only=True, stride=1, require_data=True)
    p = predict(model, data, idx)
    key = pd.MultiIndex.from_arrays([data.w.person_id.to_numpy()[idx], data.w.win_end.to_numpy()[idx]])
    s = pd.DataFrame(p, index=key, columns=["hr", "spo2"])
    mk = pd.MultiIndex.from_arrays([m.person_id.to_numpy(), m.win_end.to_numpy()])
    s = s.reindex(mk)
    return {"hr": s.hr.to_numpy(), "spo2": s.spo2.to_numpy()}

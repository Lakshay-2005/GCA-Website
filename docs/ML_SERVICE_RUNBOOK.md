# Detector service runbook (shadow mode)

The detector (`ml/service`) is a private FastAPI app that runs the frozen GRU and the NEWS2-based safety rules on one elder's band data at a time. It never creates an alert and never contacts anyone. The backend calls it every 15 minutes and shows the result to caregivers only, labelled "testing". See [ML_BASELINE.md](ML_BASELINE.md) for how it works.

## 1. Deploy on Render
The repository root has a `render.yaml` Blueprint for the detector only. The backend stays as it is.

1. Render → **New → Blueprint** → choose this repository. Render reads `render.yaml` and proposes `gca-detector` (Docker, `ml/Dockerfile`, free 512 MB, Singapore, health check `/health`).
2. When asked for `ML_SERVICE_TOKEN`, paste a random value of at least 16 characters (for example `openssl rand -hex 24`). **Use the same value on the backend.** Never commit it.
3. Wait for the deploy, then check `https://<detector-host>/health` → `{"ok": true, ...}`.
4. On the **backend** service, set `ML_SERVICE_URL=https://<detector-host>` and the same `ML_SERVICE_TOKEN`, then redeploy the backend. The detector job starts on boot and runs every 15 minutes (`ML_JOB_INTERVAL_MS`).

| Variable | Where | Value |
|---|---|---|
| `ML_SERVICE_TOKEN` | detector **and** backend | same secret, ≥ 16 characters |
| `ML_SERVICE_URL` | backend | `https://<detector-host>` (no trailing slash needed) |
| `ML_REQUEST_TIMEOUT_MS` | backend (optional) | default 90000 |
| `ML_ASSESS_TIMEOUT_S` | detector (in render.yaml) | 75, below the backend timeout |
| `OMP_NUM_THREADS` | detector (in render.yaml) | 1 |

## 2. Verify
```bash
ML_SERVICE_URL=https://<detector-host> ML_SERVICE_TOKEN=<token> scripts/smoke_ml_service.sh
```
It checks `/health`, `/version` (shadow mode on, feedback learning off), that `/v1/assess` refuses requests without the token, and that a synthetic 16-day person returns a well-formed assessment with no raw scores. Expected last line: `PASS`.

Then on the website: Caregiver → People → an elder → **Monitoring** → "Personal detector". Its badge reads one of:

| Badge | Meaning |
|---|---|
| Not enabled | `ML_SERVICE_URL` or the token is missing on the backend |
| Waiting for the band | no readings from firmware ≥ 0.6.0 in the last 7 days |
| Learning / Running | the service answered; findings are listed |
| **Detector unavailable** | the service did not answer. Shown as a warning, never as "normal" |

## 3. Endpoints
| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /health` (`/healthz`) | none | 200 only if the weights loaded **and** reproduced the logits recorded at release (`service/reference.json`); 503 otherwise |
| `GET /version` | none | model version, weights hash, frozen thresholds, policy flags. No data, no secrets |
| `POST /v1/assess` | `Bearer ML_SERVICE_TOKEN` | one person's 1-minute rows → assessment. 413 above 120,000 rows, 503 if busy, 504 after `ML_ASSESS_TIMEOUT_S` |

Logs are one JSON object per line: `startup`, `request` (path, status, ms, request id) and `assess` (rows, state, number of findings, ms). Readings and tokens are never logged.

## 4. Capacity (measured)
| Where | Load | Peak memory | Time |
|---|---|---|---|
| Laptop (Windows, Python 3.13, torch 2.15 CPU), 2026-12-04 | model load + 42-day backfill + 15-min job; then 56 days | **359 MB** (260 MB after the model loads) | 0.5–0.6 s per assessment |
| CI host (Linux runner, Python 3.13), 2026-12-03 | `memprobe.py` in the runner's own Python (pytest, psutil and the simulator loaded too) | 429 MB after model load, 560 MB peak (`ru_maxrss`) | 0.5 s per assessment |
| **CI Docker image, capped at 512 MB**, 2026-12-03 | the image Render runs; smoke test with a 57-day person (80,640 rows) | **286 MB** (`memory.peak`), not OOM-killed | 508 ms in the service, 684 ms per request |

The container figure is the one that matters for Render: a 512 MB instance fits one assessment at a time with ~225 MB to spare (the service serialises them). The host figure is higher because the runner's process also holds the test tooling and the simulator. CI re-measures both on every push. If memory ever approaches the limit: keep `OMP_NUM_THREADS=1`, lower the backend's history (`HISTORY_DAYS` in `detector.service.ts`, 56 → 42), or use a 1 GB instance. A free instance sleeps after 15 idle minutes; the 15-minute job usually keeps it awake, and the backend waits up to 60 s for `/health` before marking the round "unavailable".

## 5. Failure modes
| Symptom | Cause | What happens / what to do |
|---|---|---|
| `/health` 503 "weights do not reproduce" | `gru.pt` or code drifted from the release | The service refuses to serve. Redeploy the tagged commit; never edit `reference.json` to make it pass |
| Card says "Detector unavailable" | service asleep, crashed or URL/token wrong | Backend logs `Detector service unavailable; skipping this run` and retries in 15 min. Check Render logs and the smoke test |
| `401` in backend logs | tokens differ | Set the same `ML_SERVICE_TOKEN` on both services |
| `504` | assessment over 75 s | Should not happen at current sizes (~1 s). Check CPU starvation |

## 6. Monitoring (admin only)
Admin → **Detector** has four tabs: the model card (recorded pipeline results), **data health** per band (hourly job `ml-daily-summaries`), **drift** (daily job `ml-weekly-drift`, PSI against `backend/src/integrations/ml/reference-distribution.json`) and **pilot labels** (`POST /api/v1/admin/ml-monitoring/labels`). "Recompute now" runs both jobs. Warnings: > 50 % of the last 7 days' windows fail the quality cutoff, or < 120 usable still windows after 14 days. PSI > 0.25 on any input or output is a review trigger, never an automatic retrain. Score histograms are stored in `ml_assessments.outputDrift` and never sent to caregivers.

## 7. Rollback / switch off
Unset `ML_SERVICE_URL` on the backend: the job stops and the card says "Not enabled". Data already stored in `ml_assessments` / `ml_detections` stays for the pilot review.

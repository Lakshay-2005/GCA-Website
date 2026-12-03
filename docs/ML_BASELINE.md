# Personal baseline and the ML pipeline

Two things share this name. Only the first is live.

| | What it is | Where | Status |
|---|---|---|---|
| **Usual range** | A robust per-elder baseline of heart rate and SpO₂ by time of day, compared with the last hour | `backend/src/integrations/baseline/baseline.engine.ts`, `GET /api/v1/elders/:id/baseline`, caregiver **Monitoring** page | **Live** (informational) |
| **Detector** | GRU on 15-minute windows, plus a fixed NEWS2-based safety layer and feedback learning | `ml/` | **Research only**, not deployed |

## The live usual range

- Reads real (non-simulated) readings, aggregated in the database into 15-minute windows. Nothing loads raw 20-second rows.
- A local day counts when at least 80 % of its 96 windows have data. Today never counts, because it is incomplete.
- The baseline is the median and scaled MAD of the newest `BASELINE_REQUIRED_DAYS` (default 14) qualifying days, per block: night 00–06, morning 06–12, afternoon 12–18, evening 18–24 (the elder's timezone). Older days drop off, so it keeps following the person.
- The last hour is scored as a robust z against that block. `watch` is |z| ≥ 2 and `unusual` is |z| ≥ 3 (heart rate in either direction, SpO₂ only for a drop).
- Access follows the vitals rules: the elder, linked caregivers, and trusted contacts with HEART_RATE consent.
- It is **informational**. It does not create `HEALTH_ANOMALY` alerts, and the fixed rules are not part of it.
- In the demo (mock telemetry) every reading is `simulated`, so the card honestly shows "Learning: 0 of 14 days". To demo it, run the real band for a while with `BASELINE_REQUIRED_DAYS=1`.

## What is in `ml/`

The pipeline built on synthetic data (100 people × 42 days, 1-minute sampling). Start with `ml/README.md` and `ml/ml_pipeline/PIPELINE.md` (problem contract, every step and gate decision, figures). Results on 20 unseen people: 27 of 29 events detected (93 %) at 0.089 false alerts per person-day, against 45 % for shared thresholds. On the noisier stress cohort: 80 % at 0.24. **Expect real data to look like the stress cohort.** `ml/data/` is generated and git-ignored.

CI compiles the Python so the pipeline cannot rot unnoticed. It does not retrain.

## Why the detector is not live yet

1. **Input gap.** The model needs, per minute: HR, SpO₂, movement magnitude, a signal-quality score, an off-wrist flag, and the upload time. The band currently sends HR, SpO₂, a fall flag, Wi-Fi RSSI and a sensor bitmask. The firmware reads the IMU but only uses it for fall detection. Without movement and quality the cleaning, context and sensor-health stages cannot run, and the model's features would be silently wrong.
2. **Required fixes** from PIPELINE.md step 16, none of which are optional before real use:
   1. Apply feedback adjustments in logit space and cap thresholds at 0.995 (a 1.15× multiplier can currently push a threshold above 1.0 and silence a channel).
   2. Add the NEWS2 score-2 "review today" tier, so mid-80s drops in lung patients surface (a test patient was missed by the whole system).
   3. A Scale-2 SpO₂ prescription is a clinician decision, never automatic.
   4. Recalibrate the GRU probabilities before showing any score.
   5. A clinician signs off every safety threshold. Current ones are placeholders.
3. **No real validation.** All results are from a simulator. PIPELINE.md recommends a 2–4 week shadow pilot (alerts logged, not sent) with clinician-labelled events before anything reaches a caregiver.

## Path to deploying it

1. **Firmware:** upload per-minute movement magnitude, a quality score and an off-wrist flag (extra ThingSpeak fields, mapped in `mapper.ts`) and store them on `telemetry_readings`.
2. **Hosting:** the GRU is about 100 KB, so CPU is enough. Wrap `ml/ml_pipeline/prep.py`, `safety.py`, `dl.py` and `models/gru.pt` in a small FastAPI service as a second Render web service (Python, torch CPU, about 1 GB of RAM). The backend calls it through the existing `BaselineProvider` interface, which is already the seam. Vercel cannot host it: torch exceeds its function limits. Keep this service private to the backend.
3. **Reload-and-reproduce check** at service start: re-score a bundled sample and compare with stored scores (PIPELINE.md step 15).
4. **Shadow mode** first (see above), then enable `HEALTH_ANOMALY` creation through `AlertService` so consent and escalation apply.
5. Then the monitoring and retraining plan in PIPELINE.md step 16.

# Personal baseline and the ML detector

Three layers. Each is labelled with what it can and cannot do.

| Layer | What it does | Where | Status |
|---|---|---|---|
| **Usual range** | Robust per-elder HR/SpO₂ range by time of day, compared with the last hour | `backend/src/integrations/baseline/baseline.engine.ts`, Monitoring page | **Live**, informational |
| **Detector** | The trained GRU plus NEWS2-based fixed rules, on movement + quality + vitals from the band | `ml/service` (Python), `backend/src/services/detector.service.ts`, Monitoring page | **Built; shadow mode only.** Needs a service deploy, firmware ≥ 0.6.0 and a pilot |
| **Alerts from either** | `HEALTH_ANOMALY` alerts to caregivers | not built, on purpose | **Off** |

## Usual range (live)
- Real (non-simulated) readings, aggregated in the database to 15-minute windows.
- A local day counts when at least 80 % of its 96 windows have data. Today never counts.
- Median and scaled MAD of the newest `BASELINE_REQUIRED_DAYS` (default 14) qualifying days, per block: night 00–06, morning 06–12, afternoon 12–18, evening 18–24. Older days drop off.
- The last hour is scored as a robust z: `watch` at |z| ≥ 2, `unusual` at |z| ≥ 3 (HR either way, SpO₂ only a drop).
- Works with **any** firmware, because it needs only HR and SpO₂.

## Detector (shadow mode)

### Data path
```
band (firmware ≥ 0.6.0)  → ThingSpeak field7 (health bits + movement + quality proxy + off-wrist)
  → backend mapper.ts decodes → telemetry_readings (accelDynG, signalQuality, offWrist)
  → detector job (every 15 min, per elder with real extended readings)
      rolls readings up to 1-minute rows, last 56 days, in the elder's local time
  → POST ml/service /v1/assess   (Bearer ML_SERVICE_TOKEN)
      prep.py: clean → context → 15-min windows → 14-day personal baseline
      dl.py:   GRU over the last 24 h + the 14 calibration days
      safety.py: NEWS2 rules with streaming confirmation (15 min, quality ≥ 80) + the "review today" tier
  → ml_assessments (latest) + ml_detections (append-only shadow log)
  → caregiver Monitoring page: "Personal detector (testing)"
```
The service runs the same research code that was trained and evaluated (`prep.py`, `dl.py`, `safety.py`, `evaluate.py`). It checks at startup that `gru.pt` reproduces recorded outputs (`service/reference.json`) and refuses to serve otherwise.

### Decisions that follow PIPELINE.md step 16 ("required before any real use")
| Required fix | What was done |
|---|---|
| Feedback learning can push a threshold above 1.0 | **Left out entirely** (it delivered no benefit in the test either) |
| Add the NEWS2 score-2 "review today" tier | **Done**: `caution` findings from `safety_alerts` |
| Scale 2 is a clinician decision, never automatic | Scale **1** always; no UI or code path sets 2 |
| Recalibrate GRU probabilities before showing scores | **Raw scores are never returned or shown**, only "above the frozen threshold" flags |
| Clinician signs off every threshold | **Not done and cannot be by software.** Hence shadow mode: no alert is created, no one is notified, and only caregivers see findings |

### The signals the band now reports (firmware 0.6.0)
| Signal | How it is measured | Honest limits |
|---|---|---|
| Movement | Mean of \|(\|a\| − 1 g)\| over each ~20 s upload interval, from the MPU6500 sampled every 50 ms | ±2 g range, so hard impacts saturate; fine for the model's 0.003–0.3 g band |
| Quality | Share of 1 Hz ticks with a valid HR **and** SpO₂ | **A proxy.** The MAX30100 driver exposes no quality score. The training data's quality had its own scale, so safety confirmation (quality ≥ 80) will be stricter or looser than simulated until calibrated in the pilot |
| Off-wrist | No valid pulse for 60 s | The MAX30100 has no proximity sensor, so a badly fitted band also reads "off wrist" |

Everything is packed into the existing **field7**, so the ThingSpeak channel needs no change.

### Why it is still not "live" in the sense of alerting
1. **Never validated on real people.** All results are from a simulator (27 of 29 events at 0.089 false alerts per person-day on held-out simulated people; 80 % at 0.24 on the noisier stress cohort). Real MAX30100 data is noisier than either. Expect worse.
2. **The quality proxy and the simulator disagree** (above), which shifts the safety layer's behaviour in ways only real data can quantify.
3. **Thresholds are placeholders** until a clinician signs off.
4. **The MAX30100 is a weak SpO₂ sensor** (motion- and fit-sensitive, no skin-tone correction); the model cannot fix bad input.
5. Not tested on a physical board by me: the firmware compiles and its logic is unit-tested on the host, but flashing and verifying on the wristband is yours (`pio run -t upload`, then watch `/api/v1/elders/:id/detector`).

### Moving from shadow to alerts (not implemented)
1. A 2–4 week pilot on a real band with clinician-labelled events and reference oximeter spot checks. Compare `ml_detections` with what happened.
2. Recalibrate the simulator's noise/quality/missingness to the pilot; retrain; rerun steps 1–14 (`ml/ml_pipeline/PIPELINE.md`).
3. Clinician signs off thresholds and the SpO₂ scale policy.
4. Only then create `HEALTH_ANOMALY` alerts through `AlertService` so consent and escalation rules apply.

## Deploying the service
See [DEPLOYMENT.md](DEPLOYMENT.md#detector-service-optional-shadow-mode). Backend variables: `ML_SERVICE_URL`, `ML_SERVICE_TOKEN` ([ENVIRONMENT_CONFIGURATION.md](ENVIRONMENT_CONFIGURATION.md)). With them unset the detector is off and the page says so. Step-by-step setup: [ML_SERVICE_RUNBOOK.md](ML_SERVICE_RUNBOOK.md).

## Seeing how it was chosen and how it is doing
**Admin → Detector** has four tabs:
- the model card: the shared-threshold baseline vs the personal GRU, all nine options compared, test vs shifted with CIs, the fresh-cohort check, a day-by-day replay of the live service, the gates and the figures;
- data health per band;
- weekly drift;
- pilot labels.

Pilot: [PILOT_PROTOCOL.md](PILOT_PROTOCOL.md). Thresholds to sign off: [CLINICIAN_SIGNOFF.md](CLINICIAN_SIGNOFF.md).

## What is in `ml/`
The research pipeline (synthetic data, 100 people × 42 days, 1-minute sampling): start with `ml/README.md` and `ml/ml_pipeline/PIPELINE.md`. `ml/data/` is generated and git-ignored.

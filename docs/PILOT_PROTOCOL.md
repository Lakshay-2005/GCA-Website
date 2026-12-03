# Pilot protocol: personal detector in shadow mode

**Status: draft for the pilot lead and a clinician. Nothing here is approved.** A real pilot needs ethics approval and written consent before the first band is worn. Gate D in `ml/ml_pipeline/PIPELINE.md` stays pending until the pilot ends and a clinician signs off ([CLINICIAN_SIGNOFF.md](CLINICIAN_SIGNOFF.md)).

## 1. What the pilot answers
1. Does the personal detector catch real health changes, measured against confirmed events (recall, delay), and how often does it flag something that was not confirmed (per person-day)?
2. Does the simulator match real bands? (`ml/generator/calibrate.py` on the pilot data, compared against the simulator's settings.)
3. Is the band's data good enough? (Admin → Detector → Data health: coverage, the share of windows rejected for quality, still windows for calibration.)

## 2. Rules for the whole pilot
- **Shadow mode.** The detector never sends an alert, SMS or call. Caregivers see its findings on the Monitoring page, labelled "testing". The existing SOS, fall and threshold alerts work as they do today.
- **SpO₂ scale.** Everyone stays on NEWS2 Scale 1 unless a clinician records Scale 2 for that person (`spo2_scale` in the participants file). The software never changes it.
- **Thresholds are placeholders** until clinician sign-off. Raw model scores are never shown to anyone. Feedback learning stays off.
- **Stop criteria.** Stop someone's participation if they or their family ask, if the band causes skin problems, or if the shadow findings cause distress.

## 3. Participants and equipment
- 10 to 20 people aged 65 or over, living at home, with a caregiver on GCA. Include some people with chronic lung disease or on beta-blockers: these are the groups where the simulator was weakest.
- Wristband with firmware **≥ 0.6.0** (it reports movement, quality and off-wrist). Check this on Admin → Devices.
- A CE- or FDA-cleared **finger pulse oximeter** for reference checks, and an ECG or clinic visit for confirming heart-rate events where possible.

## 4. Schedule
| Days | What happens |
|---|---|
| 0 | Consent; fill in `pilot_participants.csv`; fit the band; check Data health the next day |
| 1–14 | Calibration: the detector is "learning". Wear the band day and night as much as possible |
| 15–56 | Monitoring in shadow mode. Weekly 10-minute call with the caregiver |
| Daily | One **reference check** at seated rest (`pilot_reference_checks.csv`) |
| Weekly | One night-time reference check if the family agrees |
| End | Export, analyse, then a clinician review of every confirmed event and every unconfirmed finding |

## 5. Labelling events (ground truth)
An event is labelled only when a reference measurement or a clinician confirms it. "The detector flagged it" is not confirmation.

| `type` | Channel | Label it when (proposed, for the clinician to confirm) |
|---|---|---|
| `hypoxemia_sustained` | spo2 | reference SpO₂ ≤ 91 % (Scale 1) or ≤ 85 % (Scale 2) for ≥ 10 min, or clinician-diagnosed |
| `gradual_spo2_decline` | spo2 | reference resting SpO₂ ≥ 3 points below the person's baseline over days |
| `resting_tachycardia` | hr | resting HR ≥ 111 bpm for ≥ 30 min, confirmed by reference or ECG |
| `bradycardia` | hr | HR ≤ 40 bpm confirmed by ECG, or a medication-related episode the clinician records |
| `gradual_hr_drift` | hr | resting HR ≥ 10 bpm above the person's baseline over days |
| `other` | – | anything clinically relevant that fits none of the above (kept but not scored) |

Record labels on Admin → Detector → **Pilot labels**, or in `pilot_events.csv`. Write start and end as local time. **Never write names or identifying notes**: the ingest tool drops free text anyway.

## 6. Export and analysis
1. **Export (an admin, read-only).** Connect with a role that can only read, and run:
   ```sql
   SET default_transaction_read_only = on;
   \copy (SELECT "elderId" AS elder_id, "recordedAt" AS recorded_at, "receivedAt" AS received_at, "heartRate" AS heart_rate, spo2,
                 "accelDynG" AS accel_dyn_g, "signalQuality" AS signal_quality, "offWrist" AS off_wrist, simulated
          FROM telemetry_readings WHERE "elderId" IN (<pilot elder ids>) AND "recordedAt" >= '<start>') TO 'telemetry.csv' CSV HEADER
   \copy (SELECT "elderId" AS elder_id, kind, channel, tier, rule, "firedAt" AS fired_at FROM ml_detections
          WHERE "elderId" IN (<pilot elder ids>)) TO 'detections.csv' CSV HEADER
   ```
   Keep the files on an encrypted drive, never in the repository.
2. **Pseudonymise:** `PILOT_PSEUDONYM_KEY=<secret> python ml/tools/ingest_real.py --telemetry telemetry.csv --participants pilot_participants.csv --labels pilot_events.csv --detections detections.csv --out ml/data/pilot`. The key stays with the pilot lead. `ml/data` is git-ignored.
3. **Score the shadow log:** `python ml/tools/shadow_report.py --data ml/data/pilot --out ml/reports/shadow_pilot`, which gives recall, unconfirmed findings per person-day, delay, precision, band notices, CIs and figures.
4. **Calibrate the simulator:** `python ml/generator/calibrate.py --input ml/data/pilot/device_input.parquet --out ml/reports/calibration_pilot`.
5. Then follow [ml/ml_pipeline/RERUN_ON_REAL.md](../ml/ml_pipeline/RERUN_ON_REAL.md).

## 7. What would justify asking for Gate D (proposal; the clinician decides)
- Every confirmed severe event (the NEWS2 score-3 bands) is caught by the safety rules or the personal path. A single miss is reviewed case by case.
- The lower bound of the 95 % CI for recall on confirmed events is acceptable to the clinician.
- Unconfirmed findings per person-day ≤ 0.10, and caregivers say the volume is bearable.
- In at least 80 % of participants, more than half of windows pass the quality cutoff.

## Templates
`docs/pilot_templates/`: `pilot_participants.csv`, `pilot_events.csv`, `pilot_reference_checks.csv` and `pilot_band_issues.csv`. Each has one example row; delete it before use.

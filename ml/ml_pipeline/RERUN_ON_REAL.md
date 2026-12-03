# Re-running the pipeline on real data

Everything in `ml/` so far was built and evaluated on **simulated** people (wristsim). This is the order of work when pilot data exists ([docs/PILOT_PROTOCOL.md](../../docs/PILOT_PROTOCOL.md)). The pipeline's gates still apply: each step stops for approval, as in `PIPELINE.md`.

## 0. Ground rules
- The simulated final test set is spent (touch 1, 2026-12-03). Real data gets **its own** split by person, decided before anyone looks at results, and its own one-time final test.
- Never tune on the people you report on. Never retrain automatically from drift reports or labels.
- Thresholds stay "placeholder until clinician sign-off". Feedback learning stays off. The SpO₂ scale comes only from the clinician.
- Every override goes into `PIPELINE.md` under **Overrides**, with the reason and who asked.

## 1. Ingest (read-only, pseudonymised)
```bash
PILOT_PSEUDONYM_KEY=<secret> python tools/ingest_real.py --telemetry telemetry.csv --participants pilot_participants.csv \
    --labels pilot_events.csv --detections detections.csv --out data/pilot
```
Check `data/pilot/manifest.json`: the row counts, and the columns that were dropped.

## 2. First, score what ran live (no model changes)
`python tools/shadow_report.py --data data/pilot --out reports/shadow_pilot`. This is the honest answer to "did the frozen detector work on real people?" It uses the shadow log that was stored live, so it cannot have been tuned to these people. Report it before anything else changes.

## 3. Check the simulator against reality
`python generator/calibrate.py --input data/pilot/device_input.parquet --out reports/calibration_pilot`. Compare its `suggested_config.json` and the person-level distributions with `generator/ASSUMPTIONS.md`. Where they differ (packet loss, outages, stuck readings, quality, resting HR and SpO₂ spread), update the generator with `wristsim.py --config-json` plus reviewed edits, and record each change in ASSUMPTIONS.md with its source. Known limit: `hr_sleep_drop` comes out about 4 bpm high on synthetic data, because the day-night difference also contains the daily rhythm. Treat it as a ranking, not a value.

## 4. Regenerate and re-run steps 4–13 on the recalibrated simulator
Use new seeds (record them), the same person-level split rules, and a new frozen system at Gate C. Steps: `process_cohort.py`, `03_model.py` / `train_dl.py`, `04_eval.py`. The validation people remain the only ones used for thresholds and recalibration (`tools/recalibrate_gru.py`).

## 5. Real-data evaluation (one touch)
Split the pilot people before analysis: for example, half to check calibration and thresholds, half held out. Run the frozen system on the held-out half **once**, with the same matching rules (finding between the event start and 2 h after the event end), and report recall, false or unconfirmed findings per person-day, delay and CIs. If labels are sparse, say so: with fewer than ~20 confirmed events the CIs will be wide, and the right answer may be "collect more", not "ship".

## 6. Before any alerting (Gate D)
- Clinician sign-off on every threshold in [docs/CLINICIAN_SIGNOFF.md](../../docs/CLINICIAN_SIGNOFF.md), including the review-today tier and the confirmation stage. On the fresh synthetic cohort, the confirmation stage caught fewer severe drops (12 vs 17 of 20).
- Run the detector in shadow mode for at least as long again after any change.
- Only then build the alert path: HEALTH_ANOMALY alerts, escalation, wording, and opt-in per family. This is deliberately not built.

## Files
| Tool | Purpose |
|---|---|
| `tools/ingest_real.py` | export → device schema, pseudonymised, read-only |
| `tools/shadow_report.py` | shadow log vs labels; `--from-sim` replays production on a simulated cohort |
| `generator/calibrate.py` | band data → simulator settings; `--truth` scores recovery on simulated cohorts |
| `tools/export_reference.py` | reference distributions for the live drift job |
| `tools/recalibrate_gru.py` | Platt / isotonic calibration saved with the model |
| `ml_pipeline/fresh_cohort_eval.py` | frozen system on a fresh simulated cohort (needs an Override line) |

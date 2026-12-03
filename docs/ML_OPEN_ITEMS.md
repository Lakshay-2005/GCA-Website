# ML detector: open items and known problems

Status as of 2026-12-04. Companion to [ML_BASELINE.md](ML_BASELINE.md) and [ML_PIPELINE_LIMITS.md](ML_PIPELINE_LIMITS.md) (what is left in the pipeline itself, and what cannot be done).

## Done
- Usual-range card live (any firmware).
- Firmware 0.6.0 (movement, quality proxy, off-wrist in `field7`): built and host-tested, **not flashed**.
- Backend decoding, storage, detector job, caregiver endpoint, Monitoring card.
- `ml/service` (FastAPI + frozen GRU + safety rules) with tests and a Docker image, both checked in CI.
- Production migration `20261203120000_band_signals_and_detector` applied to Neon on 2026-12-03 (additive: 3 nullable columns, 2 tables).
- 2026-12-04, PRs #29–#33 (not merged yet):
  - Detector ready to deploy: `render.yaml`, [ML_SERVICE_RUNBOOK.md](ML_SERVICE_RUNBOOK.md), `/health`, `/version`, JSON logs, timeouts, an input contract and `scripts/smoke_ml_service.sh`. The image peaked at 286 MB inside a 512 MB limit in CI.
  - The card says "Detector unavailable", never "normal", when the service is down.
  - Monitoring: daily band health and weekly drift on Admin → Detector, which also has a model card.
  - Feedback learning fixed (still off); Scale-2 review-today tier; GRU recalibration; fresh-cohort check.
  - Pilot tooling: `calibrate.py`, `ingest_real.py`, `shadow_report.py`, [PILOT_PROTOCOL.md](PILOT_PROTOCOL.md), [CLINICIAN_SIGNOFF.md](CLINICIAN_SIGNOFF.md).

## Waiting on the hardware (not possible yet)
| Item | Why it waits |
|---|---|
| Flash firmware 0.6.0 (`cd firmware && pio run -e nodemcuv2 -t upload`) | The prototype is not available. Until then the band sends no movement/quality/off-wrist, and the detector card says "Waiting for the wearable". |
| Check the packed `field7` on a real ThingSpeak entry | Only a real band proves the decode (the unit tests prove the maths, not the board). Expect values above 4096 once flashed. |
| Check the quality proxy and off-wrist rule against reality | Wear the band normally, then with a loose fit and off the wrist, and compare with the Monitoring page. |
| MAX30100 SpO₂ accuracy vs a reference oximeter | Needed for the pilot; the sensor is motion- and fit-sensitive. |

## Needs your action (not hardware)
| Item | How |
|---|---|
| **Merge PRs #29–#33** (in order) | Each is stacked on the one before. CI must be green on each |
| **Run the production migration** `20261204120000_ml_monitoring` | Additive (1 nullable column, 3 tables). Back up first; `npx prisma migrate deploy` from `backend/` with the direct URL |
| **Deploy the detector service** | Render → New → Blueprint (`render.yaml`). Step by step in [ML_SERVICE_RUNBOOK.md](ML_SERVICE_RUNBOOK.md) |
| **Set the token on Render** (backend **and** detector, same value) | `ML_SERVICE_TOKEN` is already generated in `backend/.env.production` (local, git-ignored). Copy it into both Render services. |
| **Set `ML_SERVICE_URL` on the Render backend** | `https://<detector-host>`. Empty means the detector is off. Redeploy the backend afterwards. |
| Vercel / frontend | Nothing to add: the frontend only calls the backend. |
| Optional: `BASELINE_REQUIRED_DAYS=1` on Render | Only to demo the usual-range card sooner on the real band. |

## Not done, by design
- **No alerts from the detector or the usual range.** Everything is shadow mode; nobody is notified. Creating `HEALTH_ANOMALY` alerts is the last step, after the pilot and sign-off (see below).
- **Feedback learning is off in production.** It is fixed (logit space, capped at 0.995, cannot silence a channel) but unproven without real caregiver answers.
- **SpO₂ scale 2 is never set.** It is a clinician decision; scale 1 is fixed.
- **Raw GRU scores are never shown.** A Platt recalibration is saved with the model and verified at startup, for monitoring only.
- Elder and trusted-contact views do not show detector output.

## Known problems and risks
1. **Never validated on real people.** Held-out simulated people: 27 of 29 events at 0.089 false alerts per person-day. The noisier stress cohort: 80 % at 0.24. Real data will likely look worse.
2. **Quality proxy mismatch.** Firmware quality is "share of 1 Hz ticks with valid HR and SpO₂"; training quality had a different scale. The safety layer's confirmation (quality ≥ 80 for 70 % of 15 minutes) may confirm too rarely or too often until calibrated on real data.
3. **Off-wrist is inferred** (no valid pulse for 60 s). A poorly fitted band looks off-wrist.
4. **Known model gap:** a lung-disease test patient (P088) with a mid-80s SpO₂ drop was missed by the whole system. A Scale-2 "review today" tier now exists and is tested, but on the fresh cohort it fired only during non-events (7 times, 0 real), and drops that stay at 86–87 % remain uncovered.
4c. **The card would be noisy in production:** a day-by-day replay of the live service on the fresh cohort gave 1.76 unconfirmed findings per person-day, mostly the unconfirmed SpO₂ caution tier (1.29). The personal model gave 0.02. Decide whether to confirm or hide the caution tier (CLINICIAN_SIGNOFF A6).
4b. **Safety-layer confirmation loses severe drops on the fresh cohort:** 17 of 20 caught by the raw rules, 12 after confirmation, 11 after review (test set: 6, 8, 6 of 8). Flagged for the clinician ([CLINICIAN_SIGNOFF.md](CLINICIAN_SIGNOFF.md) B3).
5. **Clinical thresholds are placeholders** (NEWS2-based) until a clinician signs off.
6. **Daylight-saving zones:** the service uses one UTC offset per request, so history across a DST change is off by an hour. India has no DST, so this does not affect the current setup.
7. **Memory on a small host:** the Docker image peaked at 286 MB on a 57-day request inside a 512 MB limit (CI, 2026-12-03). Not yet measured on Render itself. The CI runner's own Python process reaches 560 MB because it also holds the test tooling. A cold start takes about 15 s; the backend waits up to 60 s for `/health`.
8. **Detector job cost grows with elders:** each assessment sends up to 56 days of minute rows (~2 MB). Fine for a handful of elders; shard or reduce the frequency beyond that.
9. **Sage prompt** still says "do not claim a baseline"; correct today (Sage does not receive it). Update it if the baseline summary is ever passed to Sage.

## Path from shadow mode to alerts
1. Flash 0.6.0; run 2–4 weeks on a real wearer with clinician-labelled events and reference-oximeter spot checks. Compare `ml_detections` with what happened.
2. Recalibrate the simulator's noise, quality and missingness to the pilot data; retrain; rerun pipeline steps 1–14 (`ml/ml_pipeline/PIPELINE.md`).
3. Clinician signs off every threshold and the SpO₂ scale policy.
4. Only then raise `HEALTH_ANOMALY` alerts through `AlertService`, so consent and escalation rules apply.

## Unrelated items still open (from earlier work)
- Custom domain; a real SMS provider (SMS is still mock; only the SIM900A backup SMS is real).
- `docs/baseline-plan.md` (untracked) has an outdated "Current state" section.
- `docs/hardware/` (7 MB `demo.mp4`, `image.png`) is untracked; decide whether to commit it.

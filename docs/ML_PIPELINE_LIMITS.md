# ML pipeline: what is done, what is left, and what cannot be done

Scope: the personal-baseline pipeline in `ml/` and how far it can honestly be taken. Status as of 2026-12-04 (phases 1–5 of the follow-up plan; see PRs #29–#33). Deployment and hardware to-dos are in [ML_OPEN_ITEMS.md](ML_OPEN_ITEMS.md); how it works is in [ML_BASELINE.md](ML_BASELINE.md). The full technical record is `ml/ml_pipeline/PIPELINE.md`.

## 1. What is done

**The pipeline (`ml/`, built on synthetic data: 100 people × 42 days, 1-minute sampling)**
- Steps 1-14 of the 16-step process are complete, with the Gate A, B and C approvals recorded in `ml/ml_pipeline/PIPELINE.md`: data inspection, EDA, problem contract, cleaning, windows and sensor health, split by person, personal-baseline features, preprocessing, baselines, training, tuning, evaluation, error analysis and a one-time final test. Step 16 (monitoring and retraining plan) is written; step 15 (deployment) was deferred.
- Nine approaches were compared on the same validation people. On the personal path alone, the shared-threshold baseline caught 6 of 23 events, a personal baseline without context 11 of 23, and the GRU 21 of 23. The chosen system is the **GRU plus a NEWS2-based safety layer**.
- **Final test, 20 unseen people:** 27 of 29 events (93 %, 95 % interval 81-100 %) at 0.089 false alerts per person-day; the shared-threshold baseline caught 13 of 29. **Noisier stress cohort, 40 people:** 43 of 54 events (80 %) at 0.241 per person-day.
- The safety layer cut urgent false alerts from 1.24 to 0.15 per person-day on test while still catching the severe events it was designed for (see its mixed result in section 4).
- Built-in protections: a frozen calibration anchor so slow drift stays visible, exclusion of abnormal episodes from the learned baseline, sensor-health notices ("check your band") instead of clinical alerts for bad data, late uploads marked as historical, and a guard that stops the final test being run twice.
- The simulator (`ml/generator/wristsim.py` v0.2.0) was calibrated against published wrist-sensor accuracy studies; assumptions are listed in `ml/generator/ASSUMPTIONS.md`.

**Integration into the product**
- **Live on the website:** a per-elder "usual range" for heart rate and SpO₂ (14-day rolling median and MAD by time of day, from real readings only) on the caregiver Monitoring page. It works with any firmware. It was merged to `main` as PR #22.
- **Built, in shadow mode (PR #23, merged):**
  - Firmware 0.6.0 reports movement, a signal-quality proxy and an off-wrist flag, packed into the existing `field7`. It builds for both targets and its logic is unit-tested.
  - The backend decodes and stores these signals, runs a detector job every 15 minutes, and serves findings to caregivers only.
  - `ml/service` is a private FastAPI service that runs the frozen GRU and safety rules without feedback learning. It checks at startup that the weights reproduce, and it ships with tests and a Docker image that CI builds and health-checks.
  - A "Personal detector (testing)" card on the Monitoring page.
  - The production database migration was applied to Neon on 2026-12-03.
- **Safeguards in the integration:** no alert is ever created or sent from the detector; the SpO₂ scale is fixed at 1; raw model scores are never shown; feedback learning is left out; the "review today" caution tier is included; and the detector is off unless `ML_SERVICE_URL` and `ML_SERVICE_TOKEN` are set.
- **Tests and CI:** engine, mapper, time-zone, service and integration tests, plus a firmware host test sharing a packing test vector with the backend. All CI jobs passed on both PRs.
- **Docs:** `ML_BASELINE.md` (how it works), `ML_OPEN_ITEMS.md` (deployment and hardware to-dos), and this file.

## 2. What is left to do

Ordered by dependency. Each item names what blocks it.

| # | Work | Blocked by | Why it matters |
|---|---|---|---|
| 1 | Gate D (deployment approval) in PIPELINE.md is still **pending** | A decision, after items 2-4 | The pipeline's own process requires it before any real use |
| 2 | **Collect real recordings** from the band: 2-4 weeks of one or more wearers, with reference-oximeter spot checks and clinician-labelled events | The prototype, a wearer, a clinician | Every number so far comes from a simulator |
| 3 | **Calibrate the simulator to real data.** `generator/calibrate.py` now exists (2026-12-04). On simulated cohorts, from band data alone, it passes 9 of 10 recovery criteria on both the main and the shifted profile. It fails `hr_sleep_drop`, which comes out about 4 bpm high. What remains is running it on real recordings | Item 2 (or access to PMData, LifeSnaps, BIDMC, DREAMT) | The simulator's parameters are assumptions, not measurements (`ml/generator/ASSUMPTIONS.md`) |
| 4 | **Retrain and re-run steps 1-14** on the calibrated data, with a fresh untouched test set. The final test set was already used once (2026-12-03) and the guard refuses a second run | Item 3 | A reused test set is no longer an honest estimate |
| 5 | **Clinician sign-off** on every safety threshold (the NEWS2-based values are placeholders) and on the SpO₂ scale policy | A clinician | Not something software can supply |
| 6 | ~~Recalibrate GRU probabilities~~ **Done 2026-12-04:** Platt, saved as `models/gru_calibration.json` and verified at service startup. On the fresh cohort, SpO₂ ECE fell from 0.080 to 0.014. Must be refitted whenever the model is retrained | Item 4 (refit) | Scores stay hidden; this is for monitoring |
| 7 | ~~Fix feedback learning~~ **Fixed 2026-12-04** (logit space, cap 0.995, a test that no channel can be silenced). The silencing was confirmed on the fresh cohort (one person's HR channel went quiet under the old rule). **Still off in production:** it needs real caregiver answers to evaluate | Items 2 and 9 | It showed no benefit on simulated data |
| 8 | **Close the known miss** (P088: a Scale-2 chronic-lung patient with a mid-80s drop). A confirmed Scale-2 "review today" tier (≤ 85 % for 30 min) now exists, with regression tests. **It is not a proven fix:** on the fresh cohort it fired 7 times, none during a real event; the two P088-type events there were caught by the personal path, not by this tier; drops that stay at 86–87 % are still not covered | Items 2 and 5 | A real safety gap, not a tuning detail |
| 9 | **Shadow pilot, then alerts.** Compare `ml_detections` with what actually happened. Only then create `HEALTH_ANOMALY` alerts | Items 1-5 | The last step; deliberately not built |
| 10 | **Monitoring:** built 2026-12-04. Daily band data health, weekly PSI drift on inputs and outputs, and missed/unconfirmed findings once labels exist (Admin → Detector). **Retraining stays manual;** the triggers only report. It needs live data to mean anything | Items 2 and 9 | A live model with no drift monitoring degrades silently |
| 10b | **Safety layer on the fresh cohort:** of 20 truly severe sudden drops, the raw NEWS2 rules caught 17, the confirmation stage 12, and after the simulated clinician review 11. The test set showed 6, 8 and 6 of 8. The confirmation design needs clinician review | Item 5 | Safety rules are the day-one protection |
| 10c | **Production replay is noisy:** run as the live job runs it, the service gave 1.76 unconfirmed findings per person-day on the fresh cohort. Of these, 1.29 come from the unconfirmed SpO₂ caution tier and 0.44 from urgent findings without clinician review; the personal model gives 0.02. The step 14 figure (0.089) counted neither. Confirm or hide the caution tier before caregivers rely on the card | A decision (you and the clinician) | It is what caregivers would see |
| 11 | **Daylight-saving handling** in the service (one UTC offset per request today) | Only matters outside India | Minor |
| 12 | **Routine disruption** (late nights, many awakenings) is generated but scored only as a secondary check; there is no user-facing feature for it | A product decision | It is not physiological, so it was kept out of the alert path |

## 3. What cannot be done (inherent limits)

These are limits of the data, the sensor or the claim, not missing effort.

1. **It cannot be shown to work on real people without real people.** Synthetic data can only test the code and the logic. No amount of simulator tuning replaces the pilot.
2. **It cannot diagnose.** It can say "this reading is unusual for this person", never why. Medication, exercise, illness, a loose band and a real emergency look the same to it.
3. **It cannot detect a slow change quickly.** Gradual drifts (over 7-14 days) are only distinguishable from day-to-day variation after several days. Detection "days in" is by design, not a bug.
4. **It cannot judge a person from the first 14 days if those days were abnormal.** The baseline is protected against absorbing an episode, but 12 % of simulated people had an event inside calibration and it remains the weakest assumption. A person who is unwell while the baseline is learned gets a wrong "normal".
5. **It cannot see what the band does not measure.** There is no blood pressure (the hardware has no sensor), no temperature, no respiratory rate and no ECG. Arrhythmias such as atrial fibrillation are not modelled. Anything outside heart rate, SpO₂ and movement is invisible.
6. **It cannot fix a bad sensor.** The MAX30100 is motion- and fit-sensitive, has no proximity sensor and no quality output, and was never validated for SpO₂ on dark skin or on older, poorly perfused wrists. Wrist SpO₂ is disputed for darker skin tones; the real effect size must be measured on this hardware.
7. **It cannot alert about missing data as if it were normal.** When the band is off, not uploading or out of battery, the system reports "data unavailable", never "fine". One validation miss was a bradycardia during which the band delivered nothing; no model can detect that.
8. **It cannot be guaranteed to catch everything, and the false-alert rate is a trade-off.** On held-out simulated people the whole system caught 27 of 29 events at 0.089 false alerts per person-day, and **half of its alerts were false** (precision 0.50). On the noisier stress cohort: 43 of 54 events (80 %) at 0.24 per person-day and precision 0.38. Lowering false alerts lowers recall; there is no setting that gives both.
9. **It cannot be equally good for everyone.** Chronic-lung patients are the weakest group. Validation had only 0-7 events per subgroup, so fairness across skin tone, beta-blocker use, low compliance and age is **unproven, not demonstrated**.
10. **It cannot replace emergency response or a clinician.** The safety layer is a set of NEWS2-based rules with placeholder thresholds. GCA is a capstone project and not a medical device; the app does not contact emergency services.
11. **It cannot run faster than its windows.** Decisions use 15-minute windows plus a 15-minute confirmation, so a sudden event is flagged tens of minutes to hours after it starts (median delay 1.8 h on validation, 3.6 h on test). The fixed safety rules are faster (median about 48 min) but noisier.
12. **It cannot learn from caregivers yet.** Feedback learning is now bounded so it cannot silence a channel, but it stays off until real caregiver answers show it helps.

## 4. Weaknesses in the evidence

Be careful quoting the numbers.

- **Optimistic validation:** about 30 configurations were compared on 23 validation events. The validation figures are biased upward; the test figures are the honest ones.
- **Small counts:** per-event-type results use 1-11 events. "100 %" on 1-5 events is not evidence of perfection.
- **Wide intervals:** test recall 93 % has a 95 % interval of 81-100 %; false alerts 0.089 has 0.029-0.190 per person-day.
- **Same-simulator bias:** the test people come from the same generator that produced the training people. Distribution shift is only partly probed by the stress cohort, where results dropped (80 % recall; sustained hypoxaemia only 63 %, bradycardia 67 %).
- **One-time test:** the final test was run once. It cannot be rerun without a new, untouched cohort (the guard in `ml/ml_pipeline/guard.py` enforces this).
- **Transformer under-trained:** no architecture search was possible on the available CPUs; the GRU was chosen partly for that reason.
- **Quality proxy mismatch (live system):** the firmware's quality score is derived from valid-reading share and does not match the simulator's scale, so the safety layer's behaviour on real data is unpredictable until calibrated.

## 5. What I could not verify myself

| Not verified | Why |
|---|---|
| The shared Claude chat that describes the original design discussions | The link needs a signed-in browser; the extension was not connected. I worked from `ml/ml_pipeline/PIPELINE.md` instead |
| Firmware 0.6.0 on a physical board | No prototype available. It compiles for both targets and its logic is unit-tested on the host |
| The detector service running on Render | Ready to deploy (render.yaml + runbook); waiting for the owner's approval and secrets. The image passes the smoke test in CI |
| Memory use on a 512 MB host | Measured in CI: the Docker image capped at 512 MB peaked at 286 MB on a 57-day request. Not yet measured on Render itself |
| The SQL roll-up against production-scale data | Verified by integration tests on a CI Postgres with synthetic rows only |

## 6. A fair one-line summary
The pipeline is a well-tested, honestly evaluated **prototype on simulated data**, running in **shadow mode** on the website. Its value today is showing a caregiver a person's own usual range and logging what a model would have flagged. It is not yet evidence that the model can protect anyone.

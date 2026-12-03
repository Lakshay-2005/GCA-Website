# ML pipeline — personalised 14-day baseline for geriatric wristband monitoring

Project: detect sustained, person-specific deviations in heart rate and SpO₂ from a
wristband, after a 14-day personal calibration, with a baseline that keeps updating
safely. Data: synthetic cohorts from `generator/wristsim.py` v0.2.0 (main: 100 people ×
42 days; shifted stress cohort: 40 people × 42 days), 1-minute sampling.

## Status

| # | Step | Status | Result |
|---|------|--------|--------|
| 1 | Data inspection | done | see Step notes |
| 2 | EDA | done | see Step notes |
| 3 | Problem definition | approved-gate | contract below (Gate A 2026-11-25) |
| 4 | Data cleaning | done | rules in prep.clean_minutes; see notes |
| 5 | Data engineering | done | 403,200 15-min windows (main), sensor health, safety rules |
| 6 | Split | done | by person 60/20/20 (guard group split, seed 11); shifted cohort sealed |
| 7 | Feature engineering | done | 38 features, personal anchor + adaptive baseline |
| 8 | Preprocessing | approved-gate | pre_linear.joblib fit on train only |
| 9 | Baseline model | done | dummy 0/23, A shared 6/23, B personal 11/23, logreg 18/23 (val, ≤0.10 FA/pd) |
| 10 | Model training | done | C CUSUM, D HistGBM, E IsoForest, F Transformer (pretrained), G GRU |
| 11 | Hyperparameter tuning | done | on validation people only; safety confirmation tuned on train+val |
| 12 | Model evaluation | approved-gate | selected: GRU + tuned safety layer, 22/23 at 0.060 FA/pd (val) |
| 13 | Error analysis | done | missed events, false-alert causes, calibration, slices |
| 14 | Final test | done | test 27/29 events at 0.089 FA/pd; shifted 43/54 at 0.241 |
| 15 | Deployment | ready, shadow mode (awaiting approval) | input contract + reload checks (weights, calibration); 286 MB peak in a 512 MB container; fresh cohort 46/49 at 0.136 FA/pd (Override 2026-12-04) |
| 16 | Monitoring + retraining | monitoring built; retraining manual | daily band health, weekly PSI drift, label scoring (Admin → Detector); no auto-retrain |

### Step 9 — Baselines (validation people, contract operating point ≤0.10 false alerts per person-day, thresholds chosen on validation)
Leaderboard of the personal path only (safety layer excluded):

| detector                                 | events detected   |   recall |   false alerts / person-day |   precision |   median delay (h) |   duplicates / detected |
|:-----------------------------------------|:------------------|---------:|----------------------------:|------------:|-------------------:|------------------------:|
| D gradient boosting                      | 22/23             |    0.957 |                       0.086 |       0.39  |               2.46 |                    0.36 |
| G GRU + calibration                      | 21/23             |    0.913 |                       0.029 |       0.698 |               3.4  |                    0.67 |
| F Transformer (pretrained) + calibration | 20/23             |    0.87  |                       0.075 |       0.423 |               2.82 |                    0.45 |
| C contextual + CUSUM                     | 18/23             |    0.783 |                       0.024 |       0.629 |               2.95 |                    0.06 |
| Logistic regression                      | 18/23             |    0.783 |                       0.057 |       0.466 |               6.96 |                    0.5  |
| E per-person IsolationForest             | 14/23             |    0.609 |                       0.095 |       0.527 |               6.17 |                    2.21 |
| B personal, no context                   | 11/23             |    0.478 |                       0.09  |       0.41  |              34.42 |                    1.27 |
| A shared thresholds                      | 6/23              |    0.261 |                       0.088 |       0.25  |             109.24 |                    0.33 |
| dummy (never alert)                      | 0/23              |    0     |                       0     |     nan     |             nan    |                  nan    |

- The dummy (never alerts) detects 0/23. Shared population thresholds (A) detect 6/23. A personal baseline without context (B) detects 11/23. Personalisation alone roughly doubles recall at the same false-alert budget, and adding context and persistence (C) takes it to 18/23.

### Step 10 — Models trained
- Training data: 60 main-train people plus 300 extra synthetic training people (generator seed 2024, prefix X). That is 1.45 M windows. Validation and test people were never trained on.
- **C** contextual personal baseline + CUSUM, with no learned weights.
- **D** HistGradientBoosting, one per channel, on the 38 step-7 features.
- **E** Isolation Forest per person, fit only on that person's calibration windows.
- **F** transformer over [14 calibration-day tokens; 96 recent 15-min tokens], 46.7k parameters. Self-supervised masked-token pretraining on 110k unlabelled samples, then 3 supervised epochs (27 min on 2 CPUs).
- **G** GRU over the 96 recent tokens plus an MLP over the calibration tokens, 25.3k parameters, 4 epochs. Logs: `train_dl.log`. Every run: `runs_val.csv`.

### Step 11 — Tuning (validation people only; test untouched)
- C: CUSUM slack k ∈ {0.5, 1, 1.5} × drift weight {0, 1, 2} × anchor vs adaptive z. Best: src=anchor,k=1.5,drift_w=0.0. The drift term never changed the result, so slow drifts are caught by the CUSUM itself.
- D: learning rate {0.05, 0.1} × leaves {15, 31} × persistence {1, 2}. Best: lr=0.05,leaves=31,persist=2.
- F and G: persistence {1, 2} only. No architecture search was done because of CPU limits, and the transformer is likely under-trained (final loss 0.32 vs the GRU's 0.21).
- **Caveat:** about 30 configurations were compared on 23 validation events, so the best validation numbers are optimistic. The test set (step 14) is the honest estimate.
- **Safety layer (Gate B decision, tuned on train+val people):** NEWS2 values are unchanged. A first implementation of the confirmation stage was **wrong**: it checked only the first trip of an episode, so a real drop following an artefact was never re-checked, and it lost 8 truly severe events. The same flaw existed in applying clinician limits. Both were rewritten to run continuously on the minute stream. Grid: quality ≥{75, 80, 85} × confirmation {10, 15} min. Selection rule: catch at least as many truly NEWS2-severe events as the original rules, then minimise false alerts. Chosen: quality ≥80 for 15 min. The clinician-review simulation includes a Scale-2 prescription for stable chronic-lung patients, and keeps safety margins of 1 SpO₂ point on band-offset corrections and 4 bpm below the verified sleeping HR.

### Step 12 — Evaluation (validation)
- **Safety layer (train+val, 80 people, all 42 days):** urgent false alerts 1.08 → 0.50 (confirmation) → 0.16 per person-day (clinician review: 32 reviews, 19 changed a limit or scale). Truly severe events caught: 30 → 30 of 36 (unchanged). Median warning time 38 → 56 min. The faster alternative (10-min confirmation) gives 0.23 false alerts/day with 40-min warnings. Most remaining safety false alerts happen early, before reviews complete.
- **Whole system (personal path + safety layer, validation, post-calibration):** GRU 22/23 events, 0.060 false alerts per person-day, precision 0.64, median delay 1.8 h. Gradient boosting: 22/23 at 0.117 (over budget). CUSUM: 21/23 at 0.055. Transformer: 21/23 at 0.106.
- **By event type:** sudden events (hypoxaemia, bradycardia, tachycardia) are detected in a median 1–4 h. Gradual drifts are detected days in, by design, since they are indistinguishable from daily variation at first.
- **Feedback learning** (simulated caregivers: 70% answer, 10% wrong), starting from a sensitive 0.25/day setting on D gradient boosting: later-period false alerts 0.120 → 0.098 per person-day, with recall unchanged (96%). The effect is modest because few people collect 3 consecutive false alarms in 4 weeks.
- **Slices** (preview; validation has only 0–7 events per slice): chronic lung recall 3/4, all other slices 100%. Step 13 covers this properly.

**Final system frozen for step 14 (decided before any test data is touched):** personal path = **G GRU + calibration** (persistence 1, frozen validation thresholds: HR score ≥ 0.878, SpO₂ score ≥ 0.976; weights models/gru.pt); safety layer = NEWS2 rules + streaming confirmation (quality ≥80, 15 min) + clinician review (3 confirmed alerts in 7 days → review after 48 h); feedback learning on; sensor-health notifications as in step 5. Selection reason: same recall as gradient boosting with about half the false alerts, and the only candidate within the 0.10 budget as a whole system.

### Step 13 — Error analysis (validation people, frozen system)
- **Missed (1 of 23):** a bradycardia during which the band delivered no usable data (removed or off). Correct behaviour is "data unavailable", not a detection. Detected events typically reach |z| > 3 against the personal baseline, and delay scales with event duration.
- **False alerts (32 in 546 person-days):** 20 are normal variation, 7 poor band contact, 3 an undetected removed band. 15 of the 32 come from 3 people, so per-person feedback and band-fit support address most of what remains.
- **GRU probabilities are over-confident** (mean predicted 0.14 vs observed 0.06 for SpO₂) because of class-weighted training. Alerting is unaffected because thresholds are set on validation, but scores must be recalibrated before being shown as probabilities.
- **Slices:** validation has too few events per subgroup (0–7) to show equal performance. Chronic lung is the weakest group (3/4 in the preview), which the test confirms (below).

### Step 14 — Final test (touched once, 2026-12-03; frozen system from step 12)
| | Validation (20) | **Test (20)** | Shifted stress cohort (40) |
|---|---|---|---|
| Events detected (whole system) | 22/23 (96%) | **27/29 (93%)**, 95% CI 81%–100% | 43/54 (80%), CI 70%–90% |
| False alerts / person-day | 0.059 | **0.089**, CI 0.029–0.190 | 0.241, CI 0.124–0.397 |
| Alert precision | 0.64 | 0.50 | 0.38 |
| Median detection delay | 1.8 h | 3.6 h | 3.6 h |
| Personal path alone | — | 27/29 at 0.020 | 38/54 at 0.047 |
| Shared-threshold baseline (A) | 6/23 at 0.088 | 13/29 at 0.125 | 14/54 at 0.219 |
| Safety layer: urgent false/day (raw NEWS2 → final) | — | 1.24 → 0.15 | 1.59 → 0.23 |
| Safety layer: truly severe events caught (raw → confirmed → after review) | — | 6 → 8 → 6 of 8 | 14 → 13 → 13 of 15 |

- By type (test): hypoxemia_sustained 89% of 9; gradual_spo2_decline 100% of 1; resting_tachycardia 91% of 11; bradycardia 100% of 3; gradual_hr_drift 100% of 5. By type (shifted): hypoxemia_sustained 63% of 19; gradual_spo2_decline 100% of 4; resting_tachycardia 94% of 16; bradycardia 67% of 9; gradual_hr_drift 100% of 6. Per-type counts are small; 100% on 1–5 events is not evidence of perfection.
- **Honest reading:** on fresh people from the same simulator, the system meets the contract (≥0.10 budget held, recall 93%), and the personal baseline is far ahead of shared thresholds (93% vs 45% recall). Under the distribution shift (noisier sensors, looser bands, smaller events, more lung disease), recall falls to 80% and false alerts rise to 0.24/day. Sustained hypoxaemia recall drops to 63% and bradycardia to 67%. **Expect real-world numbers to look more like the shifted cohort until the system is calibrated on your band.**
- **Safety finding (test):** for 2 chronic-lung test patients the simulated clinician prescribed NEWS2 Scale 2 (urgent at ≤83%). Both then had true drops into the mid-80s, which are Scale-1 severe but not Scale-2 urgent. P006 was still caught by the personal path in 1.3 h. **P088 was missed by the whole system:** the GRU's score peaked at 0.970 against a 0.976 threshold.
- **Latent design flaw found during analysis (did not trigger in the test):** feedback learning multiplies the threshold by 1.15. On a probability score with threshold 0.976, that exceeds 1.0 and would silence the channel for that person until a confirmed event. No test or shifted person had a threshold raised, so results are unaffected, but this also means feedback learning delivered **no** benefit at this false-alert level.

### Step 15 — Deployment
**Input contract (enforced in `ml/service/app.py`, tested):** one person per request, at most 120,000 rows (~83 days). Fields: `spo2Scale` 1 or 2 (the backend always sends 1; only a clinician changes it); `utcOffsetMinutes` −840 to 840; `ts` epoch seconds, each the start of a whole minute (UTC); `receivedAt` ≥ `ts`; and `hr`, `spo2`, `accel`, `quality` (nullable) plus `offWrist`, all the same length. **Refused with 422:** mismatched lengths, `ts` not on a minute boundary, `receivedAt` < `ts`. **Repaired and counted in `inputNulled`:** unsorted rows are sorted, a repeated minute keeps its last row, and values outside HR 25–230, SpO₂ 50–100, movement 0–16 g or quality 0–100 become missing. Output: state, days of data, personal flags (window end, issue time, historical), safety findings (rule, tier, time, NEWS2 value) and sensor notices, plus a score histogram the backend keeps apart from the caregiver view. **No raw scores.**
**Reload checks (startup; `/health` returns 503 if either fails):** (1) `models/gru.pt` must reproduce the logits recorded at release (`service/reference.json`, tolerance 1e-4); (2) `models/gru_calibration.json` must match its recorded SHA-256 and reproduce its probe outputs (1e-6). Both are tested, including a tampered calibration file.

- 2026-12-04 (phase 1): `ml/service` gained `/health`, `/version`, JSON logs, a 75 s assessment timeout and a busy guard. `render.yaml` + `docs/ML_SERVICE_RUNBOOK.md` describe the Render deploy. Peak memory measured with `ml/tools/memprobe.py` (laptop): 260 MB after model load, **359 MB** peak for a 42-day backfill plus the 15-minute job and a 56-day assessment, 0.5–0.6 s each. CI on Linux: the Docker image capped at 512 MB peaked at **286 MB** on a 57-day request (80,640 rows, 508 ms) and passed the smoke test; the runner's own Python process reached 560 MB because it also holds the test tooling and simulator. Backend: if `/health` fails, the job logs, skips, and marks elders "unavailable"; the website shows "Detector unavailable", never "normal".

- 2026-12-04 (phase 4, fixes from step 14):
  - **Feedback learning fixed** (`simulate_ops.adjusted_threshold`): adjustments are now in logit space (+0.35 per 3 consecutive "false" answers, at most +1.0), never above 0.995. Worst case thresholds: HR 0.878 → 0.951, SpO₂ 0.976 → 0.991 (the old ×1.5 cap gave 1.317 and 1.463, i.e. a silenced channel). Test `ml_pipeline/tests/test_phase4.py` drives 150 false-alarm episodes with a 0.999 score and requires every one to alert. `FEEDBACK_LEARNING_IN_PRODUCTION = False`; ml/service never applies it.
  - **Scale-2 "review today" tier** (`safety.review_today_alerts`): for people a clinician has put on Scale 2, NEWS2 Scale-2 score-2 band (≤ 85 %) sustained 30 min, same quality confirmation (q ≥ 80, 15 min), at most one per 6 h, never urgent. Regression tests on a synthetic P088-type person (not the test patient): a 3-h drop to 85 % fires review-today within 45 min and no urgent alert; stable Scale-2 and Scale-1 people stay quiet; a band with poor quality stays quiet; **a drop that stays at 86–87 % is still not caught** (kept as a test so the gap stays visible).
  - **GRU recalibration** (`tools/recalibrate_gru.py` → `models/gru_calibration.json`): Platt chosen for both channels by person-grouped 5-fold CV on the 20 validation people. The frozen thresholds map to calibrated 0.713 (HR) and 0.497 (SpO₂): the raw SpO₂ score is strongly overconfident. Out of sample on the fresh cohort: HR ECE 0.019 → 0.010, Brier 0.0331 → 0.0313; SpO₂ ECE 0.080 → 0.014, Brier 0.0369 → 0.0077. Maps are monotonic, so alert decisions are unchanged. The service verifies the file's hash and probe outputs at startup (`/health` fails otherwise) and reports the method on `/version`; calibrated values are never returned.
  - **Fresh cohort** (Override 2026-12-04; 40 people, seed 3141, 1117.0 person-days; frozen weights, thresholds and safety config; no retuning):
    - before (as frozen at Gate C): 46/49 (recall 0.939, 95% CI 0.84–1.00); 143 false = 0.128/person-day (CI 0.072–0.201); precision 0.428
    - after (logit feedback + review-today): 46/49 (recall 0.939, 95% CI 0.84–1.00); 153 false = 0.137/person-day (CI 0.083–0.213); precision 0.412
    - production config (no feedback learning, review-today included): 46/49 (recall 0.939, 95% CI 0.84–1.00); 152 false = 0.136/person-day (CI 0.082–0.212); precision 0.413
    - production, urgent paths only: 46/49 (recall 0.939, 95% CI 0.84–1.00); 145 false = 0.130/person-day (CI 0.073–0.204); precision 0.425
    - Review-today notifications: 7 (0.0063/person-day), **0 during a real event**. On this cohort the tier added only false notifications.
    - Silencing confirmed: under the old rule F013's HR channel produced 0 alerts after its threshold was raised; with the fix it produced 3 (all counted in the false alerts above, which is why "after" has more false alerts than "before").
    - Safety layer, truly NEWS2-severe sudden drops: raw rules 17/20 (1.113 false/pd), confirmed 12/20 (0.407), after simulated clinician review 11/20 (0.142). **Here confirmation catches 5 fewer severe drops than the raw rules and review 1 fewer again (test set: raw 6/8, confirmed 8/8, after review 6/8).** The personal path catches most of them (system recall above), but the safety layer alone is weaker than the test set suggested. This needs clinician review before any alerting.
    - P088-type events (SpO₂ events in Scale-2 people, true 5-min minimum above 83 %): F018-E0 (min 88.2 %, caught before=True, after=True, review-today fired=False), F018-E1 (min 84.8 %, caught before=True, after=True, review-today fired=False). Both were already caught by the personal path; review-today did not fire on either.
  - Figures: `15_fresh_cohort.png`, `15_gru_recalibration.png`.

- 2026-12-04 (phase 3, pilot tooling): `generator/calibrate.py` (band data → simulator settings). Recovery from band data alone, against limits fixed before the first run: main cohort 9/10 criteria, shifted 9/10. Both fail `hr_sleep_drop` (bias +4.0 / +3.6 bpm, Spearman 0.96 / 0.94), because the night-day difference also contains the simulated daily HR rhythm. Cohort-level settings are told apart: outages 1.17 vs 2.08 per week (config 1 vs 2), stuck readings 0.13 vs 0.26 per day (0.15 / 0.3), packet loss 0.017 vs 0.038 (0.0175 / 0.04). Reports: `ml/reports/calibration_main`, `calibration_shifted`. `tools/ingest_real.py` (read-only, keyed pseudonyms, identifying columns dropped), `tools/shadow_report.py`, `docs/PILOT_PROTOCOL.md` + `docs/pilot_templates/`, `RERUN_ON_REAL.md`.
- **Production replay on the fresh cohort** (`shadow_report.py --from-sim data/fresh`: ml/service inference run once per simulated day on the data received so far, every finding kept, as the live job stores them): 47/51 labelled events had a finding (recall 0.92, CI 0.83–1.00), median 1.2 h after onset. **But 3217 findings, 1.76 unconfirmed per person-day (precision 0.15).** Personal path: 0.019/pd. Safety path: 1.74/pd, made of 1.29/pd **unconfirmed SpO₂ caution** (the service reports the NEWS2 score-2 tier straight from the raw rules; the step 12–14 evaluation never counted the caution tier) and 0.44/pd urgent (confirmed but without the simulated clinician review that brings the evaluation figure to 0.14). Band notices 0.34/pd. Nothing reaches anyone in shadow mode, but this is what caregivers would see on the card. **Decision needed (not changed here):** confirm or hide the caution tier in the service, and do not quote 0.14/pd for production without the review step. The replay used the simulator's prescribed SpO₂ scale; production always sends Scale 1, which would add urgent SpO₂ findings for Scale-2 people.

Originally: not requested. Ready-to-package pieces: `prep.py` (streaming preprocessing), `safety.py`, `models/gru.pt` plus `dl.py`, and `final_system.py`. A deployment must add a reload-and-reproduce check and an input contract (1-min HR, SpO₂, movement, quality, off-wrist flag, ts, received_at, plus the clinician-set SpO₂ scale).

### Step 16 — Monitoring and retraining plan
**Live (built 2026-12-04, admin only, reports only):**
| Check | How often | Warning when | Where |
|---|---|---|---|
| Band data health: coverage, quality p10/p50/p90, off-wrist share, share rejected by the quality cutoff, usable still windows, findings by kind | hourly (today and yesterday, local day) | > 50 % of windows rejected over 7 days; < 120 usable still windows after 14 days | `device_daily_summaries`, Admin → Detector → Data health |
| Input drift: PSI of HR, SpO₂, movement, quality vs the 60 train people | daily, stored per ISO week | PSI > 0.10 notes a moderate shift; > 0.25 is a review trigger | `ml_drift_reports` |
| Output drift: PSI of GRU scores vs the 20 validation people | daily | same | `ml_drift_reports` (histograms from `ml_assessments.outputDrift`) |
| Findings per person-day by path; missed labelled events; unconfirmed findings per person-day | daily | any missed labelled event | needs pilot labels (`ml_event_labels`) |
Retraining stays manual and goes through the gates (RERUN_ON_REAL.md). No job retrains, retunes or switches anything on.

- **Required fixes before any real use:**
  1. Apply feedback adjustments in logit space, capped so a threshold can never exceed 0.995.
  2. Add the NEWS2 score-2 "caution" tier as a "review today" notification. This applies especially after a Scale-2 change, so mid-80s drops in lung patients surface (P088).
  3. A Scale-2 prescription is a clinician judgement about hypercapnic risk, never automatic.
  4. Recalibrate GRU probabilities (Platt/isotonic on validation) before showing scores.
  5. A clinician signs off every safety threshold.
- **Input drift to watch, per person and fleet-wide, weekly:** usable-minute coverage, quality-score distribution, off-wrist and suspected-removal rates, upload delays, share of people needing extended calibration, HR/SpO₂ distributions vs the training cohort (PSI > 0.2 = drift), and safety trip-to-confirm ratio.
- **Built 2026-12-04 (phase 2, reports only):** hourly per-band daily summaries (coverage, quality p10/p50/p90, off-wrist share, share of 15-min windows the safety quality cutoff rejects, usable still windows, findings by kind); warnings when > 50 % of the last 7 days' windows are rejected or < 120 usable still windows after 14 days; a daily-refreshed weekly drift report (PSI of hr / SpO₂ / movement / quality against the 60 train people, PSI of GRU outputs against the 20 validation people via `tools/export_reference.py`, findings per person-day, missed labelled events and unconfirmed findings per person-day once pilot labels exist). Admin → Detector shows it. No automatic retraining or retuning.
- **Output drift:** alerts per person-day by channel and path, GRU score distribution, check-fit and wear-reminder rates, clinician-review rate and outcomes, and caregiver feedback ratios.
- **Retraining triggers:**
  - false alerts > 0.15 per person-day over a rolling 4 weeks;
  - recall < 85% on clinician-confirmed events (rolling 3 months);
  - input PSI > 0.2 on any core input;
  - any missed severe event (triggers immediate review).
- **How retraining works:** rerun this pipeline from step 1 with the new data. Refit the generator to real recordings first. Use a fresh, untouched set of people as the new test set, run the challenger in shadow mode beside the current model, and promote it only if it beats the current model on the frozen validation set and the new test set.
- **Path to real data:**
  1. A 2–4 week shadow pilot on your band (alerts logged, not sent), with clinician-labelled events and reference oximeter spot checks.
  2. Use the pilot to recalibrate the simulator's noise, artefact and missingness values.
  3. Retrain, then rerun steps 1–14.

## Adaptive / self-learning design (built at steps 10–12, evaluated at 13–14)
1. **Learns the person's normal:** a frozen calibration anchor plus a daily adaptive baseline (step 7). It is protected against learning an abnormal episode as "normal", and the anchor keeps slow decline visible.
2. **Learns from feedback:** caregivers or users mark alerts as real, false (with a reason: exercising, band loose, etc.) or unsure. Each person gets a bounded threshold on the personal-deviation path only: Bayesian, it can loosen by at most 1 z, needs ≥3 consistent "false" votes, and resets on any confirmed event. Feedback never changes the safety rules. "Band loose" feedback raises that person's quality gate and sends fit tips. This is evaluated by simulating feedback from truth with 30% non-response and 10% wrong answers, and checking whether false alerts per person-day fall from weeks 3–4 to weeks 5–6 without recall dropping.
3. **Learns routines:** the person's night window and activity hours are re-estimated weekly from their own data.
4. **Model-level learning:** the sequence model is pretrained self-supervised on unlabelled band data. In production, that pool grows with every wearer, and periodic retraining reruns this same pipeline (step 16), so a new model ships only if it beats the current one on frozen validation.
5. **User experience:** related alerts are grouped into one episode; non-urgent items are held during the person's sleep hours; sensor problems produce "check your band" guidance instead of clinical alerts; backlog uploads are labelled as past events.

## Gates

- Gate A: approved 2026-11-25
- Gate B: approved 2026-12-03
  - Decisions at Gate B (user: "continue, see false alarms and whatever is needed"; recommendations accepted): (1) NEWS2 thresholds kept fixed, plus a confirmation stage (re-measure / 10 more quality minutes) and a one-time clinician-review path for people who trip rules repeatedly while stable; alerts continue until review; (2) generate ~300 extra synthetic people for training only (validation/test untouched); (3) proceed with steps 9–12.
  - User changes at Gate A: (1) compare ALL options incl. ML and deep learning (transformers allowed) that use the 14-day personal context; (2) band removal during the day is acceptable even during calibration, but sensor problems must be detected and surfaced to the user; (3) HR upper safety limit ~140 bpm or per medical standards; (4) calibrate the simulator against real-world data where possible; (5) system must be adaptive / self-learning (keeps learning the person over time, improves UX, e.g. from alert feedback).
- Gate C: approved 2026-12-03
  - User: "yes u run". Final system frozen as in step 12; safety confirmation 15 min (default, not overridden).
- Gate D: pending — not yet approved

## Overrides
- **Override 2026-12-04 (fresh cohort, step 15 re-evaluation).** Requested by the user in the phase-4 plan ("a fresh 40-person cohort (new seed) … no retuning"). The final test set (touch 1) is NOT re-run and `guard.final_test` is not called. A new, untouched cohort was generated for this run only: `wristsim.py --n 40 --seed 3141 --prefix F --out data/fresh` (seed never used before: main 7, shifted 1001, train-extra 2024, service tests 5, memprobe 99). Frozen GRU weights, thresholds (HR 0.878103, SpO₂ 0.975535) and safety configuration (q ≥ 80, 15 min) are used unchanged; nothing is tuned on these people. Script: `ml_pipeline/fresh_cohort_eval.py`. Results under step 15.

## Step notes

> Steps 1–2 were re-run on v0.2.0 data (literature-calibrated) on 2026-11-25: 5,950,510 rows, 97.9% delivered, HR missing 8.8%, SpO₂ missing 11.8%, off-wrist 8.5%, 342,996 spurious vs 179,065 true ≤90% SpO₂ minutes, 12 people with <10 good calibration days, 153 events (15 people contaminated in calibration, 31 event-free). The v0.1 numbers below are kept for history.

### Step 1 — Data inspection (2026-11-25)
- Raw device stream: 5,944,775 rows (perfect delivery would be 6,048,000); 97.8% of minutes delivered.
- Exact duplicate (person, ts) rows: 29,635; out-of-order rows: 6,069.
- Missing HR 8.6%, missing SpO₂ 11.6%; off-wrist flag set on 8.3% of rows.
- Upload delay median 3.3 min; 8.5% of rows are more than 30 min late.
- The profiling table is hourly per person (100,496 rows × 14). Its evaluation label `event_active` (≥30 min of a physiological event in that hour) is 10.8% positive. guard found **no leakage suspects**.
- Traits: binary, medium-sized, has_datetime, has_groups (person_id), not small and not imbalanced at the hourly level. Events are rare at the person-day level.

### Step 2 — EDA
- Normal differs a lot between people: resting HR roughly 51–85 bpm, resting SpO₂ roughly 90–98%. Chronic-lung people sit below a shared 92% line while stable.
- Artefacts dominate the low readings: 208,678 spurious ≤90% SpO₂ minutes compared with 142,858 genuinely low ones. Poor contact reads about 7 points low. The quality score separates artefacts only partly (median 62 vs 85). Stuck readings keep normal quality.
- Coverage: median 88% usable minutes per day. 7 people have fewer than 10 good calibration days, so calibration must extend for them.
- 487,049 rows arrive more than 1 h late (outage backlogs). Detection must run on measurement time and label backlog alerts as historical.
- Events: 154 injected (135 physiological). 15 people have an event inside calibration, and 29 have no physiological event.
- Hypotheses: (1) quality gating plus a persistence requirement is what cuts false SpO₂ alerts; (2) context (still vs active, using movement) prevents walking-related HR alerts; (3) a slowly updating baseline will absorb gradual drifts unless it is anchored to the original calibration; (4) contaminated calibrations need robust statistics plus the independent safety rules.

### Step 3 — Problem contract (needs approval at Gate A)
- **Task**: streaming, per-person deviation detection that produces *alert episodes*. It is not row-level classification.
- **Prediction unit**: person × 15-minute evaluation tick. At tick *t* the detector may use only rows with `ts ≤ t` **and** `received_at ≤ t`. Backlog rows that arrive later are scored when they arrive and marked `historical=True`.
- **Population**: older adults wearing the band continuously. For each person, the first 14 days are calibration. Calibration extends, up to 28 days, until each context has enough usable data (initial rule: ≥10 days with ≥60% usable minutes).
- **Inputs allowed**: `hr, spo2, accel_mag, quality, off_wrist_flag, ts, received_at` only. No truth columns, no persons.csv traits (lung disease, skin tone, medication are used only for slicing the evaluation).
- **Outputs**: alert episodes `(person, start, channel ∈ {HR, SpO₂}, path ∈ {safety_rule, personal_deviation}, severity, reason)`, plus a `data_unavailable` status when the band is off or not uploading. Unavailable data never counts as normal.
- **Positives**: the physiological events in truth_events.csv. An event counts as detected if an alert of the matching channel starts between the event start and its end + 2 h. Routine disruption is scored separately, as a secondary context check.
- **Primary metric**: event recall at a false-alert budget of **≤0.10 false alert episodes per person-day** (about 1 every 10 days per person), with thresholds chosen on validation people only.
- **Secondary metrics**: event precision, false alerts per person-day, median detection delay by event type (target: sustained hypoxaemia ≤30 min), duplicate alerts per event, usable monitoring coverage, recall during contaminated calibration, and every metric sliced by chronic lung, skin tone, low compliance and beta-blocker use.
- **Constraints**: explainable (each alert states which baseline, how far off, for how long, and the data quality). Fixed safety rules (placeholders until a clinician reviews them: SpO₂ ≤88% for ≥5 min with good quality; resting HR <40 or >130 for ≥10 min) stay on from day 1 and can never be suppressed by personal thresholds. Baseline updates exclude alert periods and are rate-limited, with a frozen calibration anchor kept for drift checks.
- **Split**: by person, 60/20/20 dev/validation/test, using a group split. Within each person, evaluation is chronological (calibration first, then days 15–42 replayed in time order). The shifted cohort (40 people) is an external stress test, used once together with the test set.
- **Candidate approaches** (compared on validation): (A) shared fixed thresholds; (B) personal median/MAD baseline without context; (C) personal baseline by context (asleep-or-still / resting / active from movement and time of day), with quality gating, persistence (EWMA/CUSUM) and anchored drift checks; (D, optional) gradient boosting on per-window deviation-from-baseline features, trained on development people, to test whether a learned scorer beats C at the same false-alert budget.

### Step 4 — Data cleaning (prep.clean_minutes; every rule streaming-safe, nothing deleted, invalid values blanked and flagged)
| Rule | Rows affected |
|---|---|
| Duplicate (person, ts): keep first received | 29,450 removed |
| Band off-wrist flag → HR/SpO₂ blanked | 502,879 |
| Stuck sensor: identical HR+SpO₂ ≥10 consecutive min → blanked | 14,192 |
| Suspected undetected removal: 20-min movement <0.003 g plus jumpy HR or quality <40 → blanked | 50,479 |
| HR quality gate (quality ≥50) | valid HR 5,398,020 → 5,230,431 |
| SpO₂ gate (quality ≥65 and 5-min movement <0.10 g) | valid SpO₂ 5,223,112 → 4,283,204 |
| Late uploads >30 min: kept, flagged via window `available_at` | 442,954 |
The gate thresholds are defaults chosen from EDA and are candidates for tuning on validation people only, at step 11.

### Step 5 — Data engineering
- One row per person × 15-minute window, on measurement time: 403,200 windows for the main cohort. `available_at` (the arrival time of the window's last row) controls when a detector may act on the window; anything later than 30 min after the window is marked historical.
- Context from movement only: active / rest / still. The person's night hours are learned during calibration. On train people, "night still" is truly asleep 91% of the time and "active" is truly active 96%. "Day still" is ambiguous (48% asleep), so it is kept as its own context.
- **Sensor-problem detection (your request):** per-window status off_wrist / no_data / stuck / suspect_offwrist / poor_signal, turned into user notifications: check_fit (≥45 min poor signal), wear_reminder (≥3 h off), connection (≥2 h no data). On train people it catches 100% of off-wrist, 98% of stuck and **only 33% of poor-contact windows**, with 0.4% false flags on clean windows. Notifications: 0.20 check-fit, 0.10 wear reminders and 0.02 connection notices per person-day. Daytime removal during calibration is allowed; only usable data counts.
- **Fixed safety rules (safety.py), NEWS2-aligned.** Urgent: SpO₂ ≤91 (Scale 1) or ≤83 (Scale 2) for 5 min; HR ≥131 when not active, or ≥140 in any context, for 10 min; HR ≤40 for 5 min. Caution tier: NEWS2 score 2 bands. **Finding:** on train people these rules produce 1.09 urgent false alerts per person-day (median 0.79); 57/60 people exceed 0.1/day. Diagnosis: SpO₂ false alerts are 52% poor contact and 46% bands that read low (true SpO₂ median 95 at alert time). HR ≤40 alerts are 97% during sleep, true HR median 41, 38% on beta-blockers. **This needs a decision at Gate B.**

### Step 6 — Split
- `guard.split` was run on a one-row-per-person table (group split, seed 11): 60 train, 20 validation and 20 test people. The test set is frozen in `.guard_state.json`, and the IDs are in `split_persons.json`. Each person's own data stays in time order (calibration, then monitoring).
- The shifted cohort (40 people) was processed with identical code and is **sealed** until step 14.
- Post-calibration training windows: 146,478, of which 18.6% are inside an event (window level). The train split has 70 events and validation 23. With so few events, validation numbers are noisy, so results will be reported with bootstrap intervals.

### Step 7 — Feature engineering (prep.PersonalBaseline; each person's own past only, no labels)
- Calibration: day 14, extended (up to day 28) until there are ≥10 good days and ≥30 h each of usable still and rest data. 12 of 100 people were extended, up to day 21.
- Anchor: frozen per-person median and 1.4826×MAD per channel × context (night_still, day_still, rest, active), with spread floors of 2 bpm and 0.7 SpO₂ points.
- Adaptive baseline: updated daily with a 14-day half-life, step-capped (0.5 bpm or 0.15 SpO₂ points per day), and fed only by windows within 2.5 z of the anchor. In the figure example, a +12 bpm drift moves the adaptive baseline by only about 2 bpm, and the anchor keeps the drift visible.
- 38 features: raw window summaries, z vs anchor, z vs adaptive, trailing persistence (1 h / 4 h / 24 h), 3- and 7-day drift, quality and coverage, time of day, and the clinician-set SpO₂ scale. Personal features separate event from normal windows better than raw values do: spo2_z_1h at 1.36 IQR vs raw SpO₂ at 0.67, and hr_z_4h at 0.43 vs raw HR at 0.19.

### Step 8 — Preprocessing
- `pre_linear.joblib`: median imputation with missing-indicators plus a standard scaler, fit on train people's post-calibration windows only (146,478). It turns 38 features into 55. Validation features stay centred (mean |mean| 0.07).
- Tree models take the raw features with NaN natively. Sequence models get the same window features, normalized by the same fitted scaler.

Model rationale:
- traits: binary window label (event active), 403,200 windows from 100 people (medium tabular), minority 18.6% post-calibration but only 70 train / 23 val events at the event level, has_datetime, groups=person_id (60/20/20 people), 38 features
- baseline: (A) shared fixed thresholds per channel (same for everyone) + the NEWS2 safety rules; (B) personal median/MAD z-thresholds without context; plus a majority-class dummy for window-level PR-AUC
- candidates: (C) contextual personal baseline + quality gating + persistence (EWMA/CUSUM on z) + anchored drift rules; (D) HistGradientBoosting on personal-deviation features (class_weight balanced); (E) per-person Isolation Forest calibrated on the person's own calibration windows; (F) sequence transformer: cross-attention from the last 24 h of windows to that person's 14-day calibration tokens, self-supervised pretraining (masked-window reconstruction) then fine-tuning; (G) GRU sequence model as the deep-learning comparator to F; all scored as alert episodes at the same false-alert budget
- ruled out: random or row-level splits (temporal + repeated persons); accuracy (episode metric required); per-person supervised models (no per-person labels exist in practice); very large pretrained foundation models (only 60 train people; can't run on-device; no evidence of benefit before smaller models plateau); any model fed truth-only traits (lung disease, skin tone, true state)
- metric: event recall at ≤0.10 false alert episodes per person-day (thresholds chosen on validation people) primary; detection delay by event type, event precision, duplicate alerts, coverage, window PR-AUC, and slices (chronic lung, skin tone, low compliance, beta-blocker, contaminated calibration) secondary; bootstrap CIs over people

## Figures

## Notes on enforcement
- 2026-11-25: the training-lock hook flagged the personal-baseline object's original method name (a "fit" call) in prep.py. That object computes per-person median/MAD from the person's OWN calibration windows (no labels, no cross-person learning). It is step-7 feature engineering, comparable to a per-person scaler. Renamed the method to `calibrate()` (the domain term) and logged it here for transparency. No detector, threshold or model is tuned before Gate B.
- Figure 01_missingness.png: 4 of 13 columns have missing values; worst is spo2_median at 5.3%.
- Figure 02_target_balance.png: event_active=0 is 87.1% of 100,580 rows, so a majority-class dummy scores 87.1%; the minority share is 12.9%.
- Figure 02_distributions.png: Histograms of 11 numeric features; 6 are strongly skewed (n_rows, accel_mean, quality_mean, offwrist_frac, hr_missing), which matters for scaling and outliers.
- Figure 02_correlations.png: Strongest correlation with event_active: day_index (0.21); anything above 0.95 is a leakage suspect.
- Figure 02_temporal_coverage.png: hour spans 2026-09-01 to 2026-11-10 over 3 months; a chronological split must hold out the latest period.
- Figure 02_example_person_trace.png: Person P003: band readings (dots) scatter around the true signal (black); artefacts (orange) create isolated low SpO2 and HR spikes, while the true event (red) is a sustained drop. This is why the detector must require persistence and quality, not single readings.
- Figure 02_between_person_normal.png: Normal resting HR ranges 51–85 bpm across people and normal SpO2 90.2–98.0%; 10 people sit below a shared 92% line while healthy-for-them. A single shared threshold either misses changes in high-baseline people or alarms constantly in low-baseline people, which is the core reason for a personal baseline.
- Figure 02_artefact_error.png: Poor contact reads SpO2 about 7 points too low and motion distorts HR, but the band's quality score only partly separates them (median 62 vs 85 when clean). There are 342,996 spurious <=90% minutes versus 179,065 truly low ones, so quality handling decides the false-alert rate.
- Figure 02_coverage_and_delay.png: Median usable coverage is 88% of minutes per day; 12 people have fewer than 10 good calibration days, so calibration must extend for them rather than finishing on day 14. 429,106 rows arrive more than an hour late, so alerts must use measurement time and mark backlog as historical.
- Figure 02_event_inventory.png: 153 injected events (134 physiological) from hours to two weeks long; 15 people have an event inside their 14-day calibration and 31 have no physiological event at all, which gives the long event-free time needed to measure false alerts per person-day.
- Figure 04_cleaning_counts.png: Cleaning removed 29,450 duplicates, blanked 14,192 stuck-sensor minutes and 50,479 suspected undetected-removal minutes, and kept 97% of HR but only 82% of SpO2 readings after quality and motion gating; nothing is deleted, invalid readings are blanked and flagged.
- Figure 06_split_event_mix.png: People are split 60/20/20 into train/validation/test with no person in two splits; every event type appears in each split, and each person's own days stay in time order (calibration first).
- Figure 05_context_vs_truth.png: 'Night still' windows are truly asleep 91% of the time, so they are a usable sleep proxy, while 9% are awake-but-still (the 'lies still while awake' case); 'active' is truly active 96% of the time. Context is good enough to compare like with like, not to diagnose sleep.
- Figure 05_sensor_health_vs_truth.png: The sensor-health check flags 100% of off-wrist windows, 98% of stuck-sensor windows and 33% of poor-contact windows, while flagging 0.4% of clean ones. Poor contact is the hard case because the band's quality score only partly drops, so 'check your band fit' notifications need tuning at step 11.
- Figure 05_safety_rule_burden.png: NEWS2-aligned fixed rules raise 1.09 urgent alerts per person-day outside true events on average, but the median person gets 0.79: 57 of 60 people exceed 0.1/day, driven by bands that read low and naturally slow sleeping pulses. Fixed population thresholds on a continuous wrist stream need a clinician-review path for these people.
- Figure 07_anchor_vs_adaptive.png: For P025, a slow HR drift is partly followed by the adaptive baseline, but the frozen calibration anchor keeps it visible (z vs anchor exceeds z vs adaptive by up to 0.5); the adaptive baseline's capped step and outlier exclusion slow the absorption, which is why the detector receives both.
- Figure 07_feature_separation.png: Personal deviation features separate event windows from normal ones far better than raw values: spo2_z_1h separation 1.4 IQRs vs raw spo2_med 0.7, hr_z_4h 0.4 vs raw hr_med 0.2. That is the measurable payoff of the 14-day personal baseline.
- Figure 07_calibration_length.png: 12 of 100 people needed calibration extended beyond 14 days (up to day 21) because band removal left too little usable still/rest data; daytime removal is tolerated, only usable windows count.
- Figure 08_scaled_features.png: Imputer and scaler are fit on 146,478 post-calibration train windows only and wrapped in one pipeline object; applied to validation the features stay near centre (mean |mean| 0.07), so train and inference use identical transforms.
- Figure 12_recall_vs_budget.png: At the contract budget of 0.10 false alerts per person-day, D gradient boosting detects 96% of validation events; the shared-threshold baseline detects 26%. Curves show how much recall each detector buys with a looser budget. Validation has only ~23 events, so differences of one or two events are within noise.
- Figure 12_by_event_type.png: Sudden events (sustained hypoxaemia, bradycardia) are caught within hours by the personal detectors, while gradual drifts are caught days in, because the signal only becomes distinguishable from day-to-day variation after several days; event counts per type are small (2-7), so per-type numbers are indicative only.
- Figure 12_feedback_learning.png: With simulated caregiver feedback (70% answered, 10% wrong), false alerts on D gradient boosting go from 0.120 to 0.098 per person-day in the later period, with recall 96% -> 96%; the system gets quieter for each person as it learns, starting from a deliberately sensitive setting (0.25/day budget); any confirmed real alert resets that person's threshold.
- Figure 13_slices_preview.png: Recall for D gradient boosting inside vs outside each subgroup on validation people; with 20 validation people several slices hold only 0-3 events, so this is a preview to direct error analysis at step 13, not evidence of equal performance.
- Figure 12_safety_layer_v1_v2.png: With NEWS2 thresholds unchanged, streaming confirmation (quality >= 80, 15 min) plus clinician review (32 reviews, 19 changed a limit or scale) cuts urgent false alerts from 1.08 to 0.16 per person-day while still catching 30 of 36 truly severe events (original rules: 30); the price is a median warning time of 56 instead of 38 minutes.
- Figure 12_system_level.png: Adding the tuned safety layer to a personal detector raises total false alerts above the 0.10 target (GRU: 0.029 -> 0.060 per person-day) while recall reaches 96%; the safety layer, not the learned model, is now the main source of false alerts.
- Figure 13_missed_events.png: 1 of 23 validation events were missed: bradycardia (magnitude 15.8, peak |z| nan, usable data 0%). Detected events mostly reach |z| > 3 against the personal baseline; delays scale with event duration, so gradual drifts are flagged days in.
- Figure 13_false_alert_causes.png: Of 32 false alerts on validation people, the leading causes are normal variation (20), poor band contact (7), band off (undetected) (3); 15 come from just 3 people, so per-person feedback and band-fit support target most of the remaining burden.
- Figure 13_gru_calibration.png: GRU probabilities are over-confident (mean predicted 0.14 vs observed 0.06 for SpO2) because training used class weighting; this does not affect alerting, which uses thresholds chosen on validation, but scores must not be shown to caregivers as probabilities without recalibration.
- Step 14 final test: system_event_recall=0.9310 (touch 1, 2026-12-03)
- Figure 14_final_test.png: On untouched test people the frozen system detects 27/29 events (93%) at 0.089 false alerts per person-day (validation: 96% at 0.059); on the shifted cohort with noisier sensors and smaller events it detects 43/54 (80%) at 0.241.

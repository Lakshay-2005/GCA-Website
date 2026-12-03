# Personal Baseline & Adaptive App — Plan

## Current state
- `backend/src/integrations/baseline/baseline.provider.ts` defines the baseline contract only; the sole provider (`NotConfiguredBaselineProvider`) always returns `not_configured`.
- Data-quality rules already specified: 14 days, ≥80 % of 20 s samples per day, simulated readings excluded, anomalies raised via `AlertService` as `HEALTH_ANOMALY`.
- Vitals covered: heart rate + SpO₂. Hardware has **no BP** sensor (needs cuff/manual entry → future work).
- `sage.prompt.ts:29` tells Sage not to claim a baseline — update once a baseline is ready.
- `node-cron` already installed for scheduled jobs.

## Key decision: no LLM context window / RAG for the baseline
- 14 days × 24 h @ 20 s ≈ 60,000 readings per vital per elder — too large and wrong tool for an LLM.
- Baseline = statistics computed in the database. The LLM (Sage) only receives a ~200-token summary, e.g. *"Resting HR usually 68±6 at night, 78±8 daytime; today 15 % above normal for 40 min."*
- RAG only becomes useful later for free text (past Sage conversations, caregiver notes) — future work.

## Baseline design (auto-updating)
1. **Hourly rollup table** `TelemetryHourly`: per elder per hour — mean, SD, min, max, sample count for HR and SpO₂ (60k rows → ~336 rows / 14 days).
2. **Nightly cron** recomputes `ElderBaseline` per elder over the **last 14 qualified days** (rolling window: oldest day drops, newest added).
   - Per time-of-day block: night / morning / afternoon / evening.
   - Use **median + MAD** (robust to spikes) instead of mean + SD.
3. **Live check** per reading: `z = (value − median) / (1.4826 × MAD)`; if |z| > ~2.5 sustained ≥ 15 min → `HEALTH_ANOMALY` alert.
4. **Fixed safety thresholds always win** (e.g. SpO₂ < 90 always alerts). Baseline adds earlier, personalised warnings; never suppresses clinical ones.
5. **UI**: "Collecting baseline: X/14 days" while collecting; "Usual range" band on vital tiles when ready.
6. **Demo**: make `BASELINE_REQUIRED_DAYS` configurable (1 day for demo) or seed backfilled history clearly labelled as demo data.

## Research backing (what proven systems do)
- **Stanford (Snyder lab, Mishra et al., Nature Biomed. Eng. 2020)**: smartwatch alerts built on the *person's own* resting-HR baseline, not population norms. RHR-Diff used a 28-day sliding window; the later **NightSignal** used the streaming **median of overnight resting HR**. Two-tier (warning / alert) system caught 63 % of COVID cases before symptoms. NightSignal 80 % sensitivity vs CuSum 72 %, RHRAD 69 %.
- Their stated limitations: needs enough **stable baseline data**; medications and exciting activities cause false alerts.
- **LLMs on raw time series**: papers (Health-LLM 2024; "Pitfalls of tokenizing temporal data" 2023; PPG agent 2025) report LLMs are weak at numerical reasoning and long number sequences; recommended practice is to compute statistics first and give the LLM a **summary**.

### Refinements adopted from research
1. **Resting HR** is the core signal: use night hours (e.g. 00:00–05:00) and, if the accelerometer is available, low-motion periods. Daytime HR is too noisy alone.
2. **Two-tier alerts**: *Yellow* (z > 2 for 30 min → Sage check-in only) and *Red* (z > 3 for 15 min, or any fixed safety threshold → caregiver alert).
3. **Slow-drift detector (CuSum)** on daily overnight-median HR: catches gradual rise over several days that a single-reading check misses.
4. **Clean baseline**: days with active alerts, illness flags or < 80 % data are excluded from the 14-day window so the "normal" isn't polluted.
5. 14 days chosen over 28 for a demoable capstone; configurable.

### Why not LLM / RAG / big ML for this
| | Our stats baseline | LLM with long context | RAG | Deep ML (LSTM etc.) |
|---|---|---|---|---|
| Handles 60k readings | Yes, cheaply in DB | No — token limits, poor at numbers | Retrieves chunks, doesn't compute stats | Yes |
| Cost per elder/day | ~free | High (API tokens) | Medium | Needs training + GPU |
| Explainable to doctor/examiner | "15 % above own normal" | Opaque | Opaque | Opaque |
| Data needed to start | 14 days | — | — | Months, many users |
| Same answer every time | Yes | No (can hallucinate) | No | Yes |
| Buildable in 2 days | Yes | — | No | No |

LLM is still used where it's strong: **talking** to the elder (Sage) using the short baseline summary.

Sources: [Stanford news](https://med.stanford.edu/news/all-news/2020/12/smartwatch-can-detect-early-signs-of-illness.html) · [Mishra et al. 2020](https://www.nature.com/articles/s41551-020-00640-6) · [Alavi et al. 2021 (NightSignal)](https://www.nature.com/articles/s41591-021-01593-2) · [Health-LLM](https://arxiv.org/html/2401.06866v1) · [Tokenizing temporal data pitfalls](https://arxiv.org/pdf/2309.06236.pdf) · [LLM PPG agent](https://arxiv.org/pdf/2502.12836) · [Wearable anomaly detection review](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8840097/)

## Adaptive app (rules, not ML — explainable)
| Signal | App behaviour |
|---|---|
| HR above own baseline for 30+ min | Sage proactively asks "How are you feeling?"; "not good" → escalate to caregiver |
| Vitals stable all week | Fewer check-ins (less nagging) |
| Elder usually talks to Sage ~7–8 am | Schedule daily check-in at that time |
| Medication reminders often missed at a given hour | Suggest shifting reminder time |
| Sage answers ("tired", "dizzy") | Stored and summarised into caregiver report |

Uses the baseline summary plus existing `SageRoutine` / `SagePreference` tables.

## Scope
### Now (~2 days)
- [ ] `TelemetryHourly` rollup + nightly baseline cron (rolling 14 days, median/MAD, time blocks)
- [ ] `ElderBaseline` table + real provider implementing `BaselineProvider`
- [ ] Deviation check → `HEALTH_ANOMALY` (safety thresholds kept), two-tier yellow/red
- [ ] Overnight resting-HR median per day + CuSum slow-drift check
- [ ] Exclude alert / low-quality days from the baseline window
- [ ] UI: "Collecting X/14 days" + "Usual range" on vital tiles
- [ ] Inject baseline summary into Sage prompt (update line 29)
- [ ] 2 adaptive rules: proactive check-in on deviation; reduce check-ins when stable
- [ ] `BASELINE_REQUIRED_DAYS` env + demo seed

### Future work
- ML anomaly detection (Isolation Forest, LSTM autoencoder)
- RAG over Sage conversation history and caregiver notes
- Learned engagement / nudge timing
- BP and additional sensors; sleep & activity tracking
- Fall-risk prediction
- Multi-vital correlation
- Clinical validation of thresholds

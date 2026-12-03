# Clinician sign-off sheet: personal detector

**Every value below is a placeholder until a clinician signs off.** The software never changes these values on its own, and the detector raises no alert until this sheet is complete and Gate D in `ml/ml_pipeline/PIPELINE.md` is approved. Mark each row **Approve**, or write the value you want in **Change to**. Add initials and the date.

Where the evidence comes from: simulated people only (`ml/ml_pipeline/PIPELINE.md`, steps 12 to 15; the fresh-cohort results are under step 15). No real patient data has been used yet.

## A. Fixed safety rules (NEWS2-based; run from day one; never personalised)
| # | Rule | Current value | Evidence / note | Approve | Change to | Initials, date |
|---|---|---|---|---|---|---|
| A1 | SpO₂ urgent, Scale 1 | ≤ 91 % sustained 5 min | NEWS2 score 3 | ☐ | | |
| A2 | SpO₂ urgent, Scale 2 | ≤ 83 % sustained 5 min | NEWS2 Scale 2 score 3 | ☐ | | |
| A3 | HR urgent, at rest | ≥ 131 bpm, not active, 10 min | NEWS2 score 3 | ☐ | | |
| A4 | HR urgent, any context | ≥ 140 bpm, 10 min | Project limit (Gate A) | ☐ | | |
| A5 | HR urgent, low | ≤ 40 bpm, 5 min | NEWS2 score 3. On simulated data, 97 % of these false alerts happened during sleep (beta-blockers 38 %) | ☐ | | |
| A6 | SpO₂ caution, Scale 1 | 92–93 % for 30 min (review tier) | NEWS2 score 2. **In the production replay this unconfirmed tier produced 1.29 findings per person-day, 89 % of them with no event.** Options: confirm it like the urgent rules (B1–B2), or hide it from caregivers | ☐ | | |
| A7 | HR caution, at rest | 111–130 bpm, not active, 30 min | NEWS2 score 2 | ☐ | | |
| A8 | "Sustained" | ≥ 80 % of minutes valid, median meets the rule | Off-wrist, stuck and low-quality SpO₂ are excluded first | ☐ | | |

## B. Confirmation stage (reduces false alerts from a loose band)
| # | Item | Current value | Evidence / note | Approve | Change to | Initials, date |
|---|---|---|---|---|---|---|
| B1 | Quality needed to confirm | quality ≥ 80 | Chosen at Gate B from 75/80/85 | ☐ | | |
| B2 | Confirmation window | 15 min, ≥ 70 % of minutes at that quality, median still meets the rule | Urgent false alerts per person-day, raw rules → confirmed → after review: test 1.24 → 0.76 → 0.15; fresh cohort 1.11 → 0.41 → 0.14 | ☐ | | |
| B3 | **Effect on severe drops** | – | Test: 6/8 raw → 8/8 confirmed → 6/8 after review. **Fresh cohort: 17/20 → 12/20 → 11/20.** Please review this trade-off specifically | ☐ | | |
| B4 | Re-fire interval | 60 min after a rule clears | | ☐ | | |

## C. Clinician review path (simulated in the evaluation; real decisions are yours)
| # | Item | Current value | Approve | Change to | Initials, date |
|---|---|---|---|---|---|
| C1 | Review requested after | 3 confirmed alerts of one family within 7 days | ☐ | | |
| C2 | SpO₂ band-offset correction | Only if reference SpO₂ ≥ 94 % and the band reads ≥ 2 points low; correct all but 1 point; at most 5 points | ☐ | | |
| C3 | Individual low-HR limit | Only if verified sleeping HR ≥ 42 bpm: min(38, sleeping HR − 4) | ☐ | | |
| C4 | NEWS2 Scale 2 | **Only a clinician sets it.** The software keeps everyone on Scale 1 | ☐ | | |

## D. Scale-2 "review today" tier (added 2026-12-04)
| # | Item | Current value | Evidence / note | Approve | Change to | Initials, date |
|---|---|---|---|---|---|---|
| D1 | Trigger | Scale-2 person, SpO₂ ≤ 85 % for 30 min, confirmed (B1–B2) | Added for the P088 miss | ☐ | | |
| D2 | Frequency | At most one per 6 h; never urgent; never escalates | | ☐ | | |
| D3 | **Known gap** | A drop that stays at 86–87 % (Scale-2 score 1) is not caught | Fresh cohort: 7 notifications, none during a real event | ☐ | | |

## E. Personal detector (GRU, shadow mode)
| # | Item | Current value | Evidence / note | Approve | Change to | Initials, date |
|---|---|---|---|---|---|---|
| E1 | Calibration period | 14 days of the person's own data; needs ≥ 120 still windows | See figure `07_calibration_length.png` in the pipeline | ☐ | | |
| E2 | HR flag threshold | model score ≥ 0.878 (≈ 0.71 calibrated probability) | Validation: 22/23 events at 0.059 false/person-day (whole system) | ☐ | | |
| E3 | SpO₂ flag threshold | model score ≥ 0.976 (≈ 0.50 calibrated probability) | Fresh cohort: whole system 46/49 at 0.136 false/person-day | ☐ | | |
| E4 | Repeat flags | Same channel re-flags only after 6 h without a flag | | ☐ | | |
| E5 | Who sees findings | Caregivers only, labelled "testing"; no SMS, no call | Shadow mode | ☐ | | |
| E6 | Feedback learning | **Off.** If enabled later: at most +1.0 logit, threshold never above 0.995 | Cannot silence a channel (tested) | ☐ | | |

## F. Data-quality notices and monitoring
| # | Item | Current value | Approve | Change to | Initials, date |
|---|---|---|---|---|---|
| F1 | "Check band fit" notice | Raised from repeated low quality or contact artefacts (sensor notices) | ☐ | | |
| F2 | Admin warning: poor quality | > 50 % of 15-min windows rejected over 7 days | ☐ | | |
| F3 | Admin warning: calibration starved | < 120 usable still windows after 14 days | ☐ | | |
| F4 | Drift review trigger | PSI > 0.25 on any input or output (report only, no automatic retraining) | ☐ | | |

## G. Decision
- ☐ Approved for continued **shadow mode** pilot only
- ☐ Approved for caregiver **notifications** (not urgent alerts), with the changes above
- ☐ Approved for **alerts** (Gate D). Requires the pilot results in [PILOT_PROTOCOL.md](PILOT_PROTOCOL.md) §7

Clinician name and registration: ______________________  Signature: ____________  Date: __________

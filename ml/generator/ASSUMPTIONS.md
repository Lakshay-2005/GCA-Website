# wristsim v0.2.0 — documented assumptions

None of these values comes from your wristband. Each is a starting assumption, to be
replaced by values estimated from real recordings (your band first; PMData/LifeSnaps for
day-to-day patterns; BIDMC for HR/SpO₂ noise) as they become available.

## People (persons.csv; hidden from the detector)
| Trait | Assumption |
|---|---|
| Age | uniform 65–92 |
| Resting HR | Normal(70, 7) bpm, clipped 50–95; beta-blocker users −6 bpm |
| Sleep HR drop | 4–12 bpm below rest |
| Walking HR rise | 12–30 bpm (halved on beta-blockers) |
| Chronic lung disease | 15% of cohort (30% in shifted cohort); resting SpO₂ Normal(92.5, 1.2), clipped 89–95; drop of 1–3 points when asleep or walking; brief 2–4 point night dips that are **normal for them, not events** |
| Others' SpO₂ | Normal(96, 1.0), clipped 93.5–98.5; sleep drop 0.3–1.5; no drop when walking |
| Routine | bedtime ~22:00 ± 0.7 h, wake ~06:20 ± 0.6 h, nightly jitter ± 0.4 h, 0–3 awakenings, naps for 10–60% of days, 0.5–3 walks/day lasting 10–40 min, awake-in-bed periods before and after sleep |
| Low compliance | 10% of people leave the band off for 10–24 h on 25–50% of days |

## Physiology
- Heart rate and SpO₂ change gradually: a first-order lag follows each change of state, plus AR(1) noise (HR φ=0.9, SpO₂ φ=0.95), a day-to-day offset and a ±3 bpm daily HR rhythm.

## Events (truth_events.csv)
| Type | Shape |
|---|---|
| Sustained hypoxaemia | SpO₂ −4 to −9 points, onset 15–60 min, lasting 1–8 h; HR +5–15 |
| Resting tachycardia | HR +12–25 at rest or asleep (half that during activity), onset 2–8 h, lasting 12–72 h |
| Bradycardia | HR −15 to −25, onset 2–15 min, lasting 0.5–6 h |
| Gradual HR drift | rises linearly by +10–18 bpm over 7–14 days, then stays raised for 2–6 days |
| Gradual SpO₂ decline | falls linearly by −2.5–5 points over 7–14 days, then stays lowered |
| Routine disruption | 2–4 nights going to bed 1.5–3 h late with 4–8 awakenings (not physiological; scored separately) |

25% of people have no event after calibration. 12% have an event inside the 14-day calibration window, to test that "usual" is not mistaken for "safe". The shifted cohort has events at 0.8× magnitude and 0.7× duration.

## Sensor (truth_artefacts.csv)
- Reading noise: HR SD 1–3 bpm and SpO₂ SD 0.5–1.2 points, both varying by person; values are reported as whole numbers.
- Motion: the chance of an artefact rises with movement. Heart rate locks to walking cadence (95–125 bpm) or picks up ±15 bpm of error. 60% of SpO₂ readings are dropped; the rest read 2–8 points low. The quality score falls by 10–45.
- Poor contact: episodes lasting 5–60 min, with frequency scaling by "loose band" (0–3 per day). SpO₂ reads 3–12 points low. The quality score falls only partly (by 5–40), so it is an imperfect flag. About 3% of nights also have 2–4 h of loose contact.
- Stuck readings: about 0.15 per day, lasting 10–40 min, repeating the last value with normal quality.
- Off-wrist: daily charging (30–90 min) and occasional removal overnight. The band flags 92% of episodes. In undetected episodes it outputs nothing or junk values. Movement is almost zero, as it would be with the band lying on a table.
- Skin tone: SpO₂ overestimation of up to +1.5 points at the darkest tone (Fitzpatrick VI), applied only when true SpO₂ is below 96. This is an assumption about the direction of the error; the real size of the effect must be measured on your hardware.

## Connectivity
- Data arrives in 5-minute packets. 0.5–3% of packets are lost, and 0.5% are duplicated.
- About one outage per week, lasting 1–30 h. The band buffers 24 h, so older data in longer outages is lost, and the backlog uploads at reconnection (`received_at` ≫ `ts`).

## v0.2.0 calibration against published validation studies (no raw real data used yet)
| Quantity | Target (source) | Simulator result |
|---|---|---|
| Wrist SpO₂ error at rest, no motion | Arms 2.4% for the EmbracePlus wristband (Frontiers Digital Health 2023); FDA limit 3.5% | Arms 2.1 (clean rest minutes). A per-person systematic offset with SD 1.8 points produces this. |
| Wrist HR error, rest vs activity | Activity error about 30% higher than rest (Bent et al., npj Digit Med 2020) | MAE 1.7 at rest vs 2.2 during activity without artefacts; 5.8 during activity including motion artefacts |
| Skin tone effect on HR | No significant effect found (Bent 2020) | None applied to HR |
| Skin tone effect on SpO₂ | Disputed for wrist devices and needs your own hardware data | Kept as a small, explicit overestimation assumption at low SpO₂ |

Not yet calibrated against raw recordings: PhysioNet (BIDMC, DREAMT), Simula (PMData) and Zenodo (LifeSnaps) are not reachable from this workspace. Plan: once those files or your own band recordings are provided, fit noise, day-to-day variability, routine and missingness parameters to them with `generator/calibrate.py` (to be added), and replace the values above.

The new enrolment field `spo2_scale` (1 or 2) stands in for a clinician-prescribed NEWS2 SpO₂ scale. Scale 2 means a target of 88–92%, for example hypercapnic COPD. In the simulation, 60% of the chronic-lung group are on Scale 2. This is the only enrolment field the detector may read.

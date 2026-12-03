# Simulator calibration: `data/main/device_input.parquet`

100 people, 4200 person-days. Estimates use band data only.

## Recovery of known parameters

| parameter | n | bias | mae | spearman | criterion | pass |
|---|---|---|---|---|---|---|
| hr_rest | 100 | 1.714 | 1.716 | 0.989 | mae <= 3.0 | True |
| hr_sleep_drop | 100 | 4.001 | 4.001 | 0.959 | mae <= 3.0 | False |
| spo2_rest | 100 | -0.124 | 0.342 | 0.986 | mae <= 1.0 | True |
| bedtime_h | 100 | -0.453 | 0.453 | 0.988 | mae <= 0.75 | True |
| wake_h | 100 | 0.354 | 0.355 | 0.982 | mae <= 0.75 | True |
| packet_loss | 100 | -0.001 | 0.001 | 0.981 | mae <= 0.005 | True |
| hr_noise | 100 | 0.264 | 0.353 | 0.882 | spearman >= 0.6 | True |

| parameter | estimate | config | rel_error | criterion | pass |
|---|---|---|---|---|---|
| outages_per_week | 1.1667 | 1.0 | 0.167 | rel err <= 0.3 | True |
| stuck_per_day | 0.1336 | 0.15 | 0.11 | rel err <= 0.4 | True |
| packet_loss_mean | 0.0172 | 0.017499999999999998 | 0.014 | rel err <= 0.25 | True |

**9/10 criteria pass.**

![recovery](recovery.png)

## Suggested generator settings

```json
{
 "_note": "Fitted by generator/calibrate.py from band data only. Person-level physiology is reported as a distribution; the generator's own draws are not overwritten automatically. Review before use.",
 "packet_loss_range": [
  0.0052,
  0.0271
 ],
 "outages_per_week": 1.17,
 "stuck_per_day": 0.134,
 "duplicate_packet_prob": 0.0249,
 "_person_distributions": {
  "hr_rest": {
   "median": 71.0,
   "p10": 60.9,
   "p90": 80.1
  },
  "hr_sleep_drop": {
   "median": 12.0,
   "p10": 9.0,
   "p90": 15.0
  },
  "spo2_rest": {
   "median": 95.0,
   "p10": 92.0,
   "p90": 98.0
  },
  "bedtime_h": {
   "median": 21.63,
   "p10": 20.64,
   "p90": 22.45
  },
  "wake_h": {
   "median": 6.63,
   "p10": 5.96,
   "p90": 7.42
  },
  "hr_noise": {
   "median": 2.1,
   "p10": 1.05,
   "p90": 3.15
  },
  "offwrist_share": {
   "median": 0.05,
   "p10": 0.03,
   "p90": 0.23
  },
  "quality_p50": {
   "median": 84.0,
   "p10": 84.0,
   "p90": 84.0
  }
 }
}
```

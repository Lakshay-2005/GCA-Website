# Simulator calibration: `data/shifted/device_input.parquet`

40 people, 1680 person-days. Estimates use band data only.

## Recovery of known parameters

| parameter | n | bias | mae | spearman | criterion | pass |
|---|---|---|---|---|---|---|
| hr_rest | 40 | 1.378 | 1.381 | 0.992 | mae <= 3.0 | True |
| hr_sleep_drop | 40 | 3.625 | 3.625 | 0.942 | mae <= 3.0 | False |
| spo2_rest | 40 | -0.026 | 0.377 | 0.95 | mae <= 1.0 | True |
| bedtime_h | 40 | -0.483 | 0.483 | 0.987 | mae <= 0.75 | True |
| wake_h | 40 | 0.395 | 0.395 | 0.979 | mae <= 0.75 | True |
| packet_loss | 40 | -0.003 | 0.003 | 0.986 | mae <= 0.005 | True |
| hr_noise | 40 | 0.126 | 0.245 | 0.923 | spearman >= 0.6 | True |

| parameter | estimate | config | rel_error | criterion | pass |
|---|---|---|---|---|---|
| outages_per_week | 2.0834 | 2.0 | 0.042 | rel err <= 0.3 | True |
| stuck_per_day | 0.2607 | 0.3 | 0.131 | rel err <= 0.4 | True |
| packet_loss_mean | 0.0377 | 0.04 | 0.057 | rel err <= 0.25 | True |

**9/10 criteria pass.**

![recovery](recovery.png)

## Suggested generator settings

```json
{
 "_note": "Fitted by generator/calibrate.py from band data only. Person-level physiology is reported as a distribution; the generator's own draws are not overwritten automatically. Review before use.",
 "packet_loss_range": [
  0.0229,
  0.0528
 ],
 "outages_per_week": 2.08,
 "stuck_per_day": 0.261,
 "duplicate_packet_prob": 0.0246,
 "_person_distributions": {
  "hr_rest": {
   "median": 71.5,
   "p10": 59.6,
   "p90": 82.0
  },
  "hr_sleep_drop": {
   "median": 11.0,
   "p10": 9.0,
   "p90": 14.0
  },
  "spo2_rest": {
   "median": 95.0,
   "p10": 93.0,
   "p90": 98.0
  },
  "bedtime_h": {
   "median": 21.68,
   "p10": 20.76,
   "p90": 22.59
  },
  "wake_h": {
   "median": 6.48,
   "p10": 5.93,
   "p90": 7.29
  },
  "hr_noise": {
   "median": 3.15,
   "p10": 2.1,
   "p90": 4.19
  },
  "offwrist_share": {
   "median": 0.04,
   "p10": 0.03,
   "p90": 0.06
  },
  "quality_p50": {
   "median": 83.5,
   "p10": 83.0,
   "p90": 84.0
  }
 }
}
```

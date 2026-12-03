import { runDailySummaries, runWeeklyDrift } from "../services/mlMonitoring.service";
import { startIntervalJob } from "./runner";

/**
 * Detector monitoring (PIPELINE.md step 16). Hourly: today's and yesterday's data-health summary per
 * band. Daily: the drift report for the last 7 days (stored per ISO week; the last run of a week wins).
 * Reports only; nothing is retrained or retuned automatically.
 */
export function startMlMonitoringJobs() {
  startIntervalJob("ml-daily-summaries", 3_600_000, runDailySummaries);
  startIntervalJob("ml-weekly-drift", 86_400_000, runWeeklyDrift);
}

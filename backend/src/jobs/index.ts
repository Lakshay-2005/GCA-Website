import { startTelemetryPollingJob } from "./telemetryPolling.job";
import { startEscalationJob } from "./escalation.job";
import { startMedicationReminderJob } from "./medicationReminder.job";
import { startDeviceStalenessJob } from "./deviceStaleness.job";
import { startDeliveryJob } from "./delivery.job";
import { startSageJob } from "./sage.job";
import { startDetectorJob } from "./detector.job";
import { startMlMonitoringJobs } from "./mlMonitoring.job";

/**
 * Background jobs. Every state change they make is a conditional database
 * update, so running more than one backend instance is safe (no double
 * escalation, reminder or SMS); extra instances only repeat cheap checks.
 * Set RUN_BACKGROUND_JOBS=false on instances that should only serve HTTP.
 */
export function startBackgroundJobs() {
  if (process.env.RUN_BACKGROUND_JOBS === "false") return;
  startTelemetryPollingJob();
  startEscalationJob();
  startDeliveryJob();
  startMedicationReminderJob();
  startDeviceStalenessJob();
  startSageJob();
  startDetectorJob();
  startMlMonitoringJobs();
}

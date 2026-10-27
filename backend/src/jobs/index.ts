import { startTelemetryPollingJob } from "./telemetryPolling.job";
import { startEscalationJob } from "./escalation.job";
import { startMedicationReminderJob } from "./medicationReminder.job";
import { startDeviceStalenessJob } from "./deviceStaleness.job";

export function startBackgroundJobs() {
  startTelemetryPollingJob();
  startEscalationJob();
  startMedicationReminderJob();
  startDeviceStalenessJob();
}

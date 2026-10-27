import cron from "node-cron";
import { refreshDoseStatuses } from "../services/medication.service";
import { logger } from "../utils/logger";

/** Medication reminder/adherence sweep (docs/10 §15, docs/14 §4.3). Runs every minute. */
export function startMedicationReminderJob() {
  return cron.schedule("* * * * *", () => {
    refreshDoseStatuses().catch((err) => logger.error({ err }, "Medication reminder job failed"));
  });
}

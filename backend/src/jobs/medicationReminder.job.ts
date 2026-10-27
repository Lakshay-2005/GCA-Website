import { materializeAllDoses, refreshDoseStatuses } from "../services/medication.service";
import { ReminderService } from "../services/reminder.service";
import { startIntervalJob } from "./runner";

/** Materializes upcoming doses (every 10 min) and advances dose/reminder states (every minute). */
export function startMedicationReminderJob() {
  const materialize = startIntervalJob("doseMaterialization", 10 * 60 * 1000, () => materializeAllDoses());
  void materialize.tick();
  return [
    materialize,
    startIntervalJob("medicationStatus", 60 * 1000, () => refreshDoseStatuses()),
    startIntervalJob("reminders", 30 * 1000, () => ReminderService.sendDue()),
  ];
}

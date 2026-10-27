import { AlertService } from "../services/alert.service";
import { env } from "../config/env";
import { startIntervalJob } from "./runner";

/**
 * Emergency escalation worker. Driven entirely by persisted deadlines
 * (ackDeadlineAt / trustedContactAckDeadlineAt), so a restart or a second
 * instance never loses or duplicates an escalation. Checks every
 * ESCALATION_CHECK_INTERVAL_MS (default 5 s), so escalation happens within
 * that interval after the 60 s caregiver deadline.
 */
export async function runEscalationCycle(now = new Date()) {
  const escalated = await AlertService.escalateDue(now);
  const tier4 = await AlertService.markEmergencyServicesDue(now);
  return { escalated, tier4 };
}

export function startEscalationJob() {
  return startIntervalJob("escalation", env.ESCALATION_CHECK_INTERVAL_MS, () => runEscalationCycle());
}

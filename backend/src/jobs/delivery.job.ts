import { DeliveryService } from "../services/delivery.service";
import { env } from "../config/env";
import { startIntervalJob } from "./runner";

/** Retries queued/failed-retryable external deliveries with exponential backoff (bounded attempts). */
export function startDeliveryJob() {
  return startIntervalJob("notificationDelivery", env.DELIVERY_CHECK_INTERVAL_MS, () => DeliveryService.processDue());
}

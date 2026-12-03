import { env } from "../config/env";
import { mlConfigured } from "../integrations/ml/ml.client";
import { runDetectorOnce } from "../services/detector.service";
import { startIntervalJob } from "./runner";

/** Shadow-mode detector: every ML_JOB_INTERVAL_MS, assess elders whose band reports the extended signals. Off unless ML_SERVICE_URL and ML_SERVICE_TOKEN are set. */
export function startDetectorJob() {
  if (!mlConfigured()) return;
  startIntervalJob("detector", env.ML_JOB_INTERVAL_MS, runDetectorOnce);
}

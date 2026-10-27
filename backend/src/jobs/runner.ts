import { logger } from "../utils/logger";

export interface JobHeartbeat {
  name: string;
  intervalMs: number;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  lastError: string | null;
  lastDurationMs: number | null;
  runs: number;
  failures: number;
}

const heartbeats = new Map<string, JobHeartbeat>();

/** Per-instance job heartbeats, reported by admin system health (never hard-coded "OK"). */
export function getJobHeartbeats(): JobHeartbeat[] {
  return [...heartbeats.values()];
}

/**
 * Runs `fn` every `intervalMs`, never overlapping itself within this process.
 * Cross-instance safety comes from the jobs themselves: every state change
 * they make is a conditional database update, so two instances running the
 * same job cannot both apply it.
 */
export function startIntervalJob(name: string, intervalMs: number, fn: () => Promise<unknown>) {
  const hb: JobHeartbeat = { name, intervalMs, lastStartedAt: null, lastFinishedAt: null, lastError: null, lastDurationMs: null, runs: 0, failures: 0 };
  heartbeats.set(name, hb);
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    const started = Date.now();
    hb.lastStartedAt = new Date(started).toISOString();
    try {
      await fn();
      hb.lastError = null;
    } catch (err) {
      hb.failures++;
      hb.lastError = (err as Error).message?.slice(0, 200) ?? "error";
      logger.error({ err, job: name }, "Background job failed");
    } finally {
      hb.runs++;
      hb.lastDurationMs = Date.now() - started;
      hb.lastFinishedAt = new Date().toISOString();
      running = false;
    }
  };

  const interval = setInterval(() => void tick(), intervalMs);
  interval.unref();
  return { interval, tick };
}

/** Runs async work over items with bounded concurrency. */
export async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const item = items[index++] as T;
      await fn(item);
    }
  });
  await Promise.all(workers);
}

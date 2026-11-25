import { createHash } from "node:crypto";
import { addDaysToKey, formatTimeInZone, localDateKey, zonedTimeToUtc } from "../utils/timezone";
import { AppError } from "../errors/AppError";

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export function stableId(key: string): string {
  const h = createHash("sha256").update(`sage:${key}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export function inQuietHours(time: string, start: string, end: string): boolean {
  if (start === end) return false;
  return start < end ? time >= start && time < end : time >= start || time < end;
}
export function localInstant(date: string, time: string, timezone: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !HHMM.test(time)) throw AppError.validation("Please specify a valid local date and time.");
  const instant = zonedTimeToUtc(date, time, timezone);
  if (!Number.isFinite(instant.getTime()) || localDateKey(instant, timezone) !== date || formatTimeInZone(instant, timezone) !== time) {
    throw AppError.validation("That local date/time does not exist. Please choose another time.");
  }
  return instant;
}
/** Next local wall-clock occurrence. Handles midnight and preserves local time across DST. */
export function nextOccurrence(time: string, days: number[], timezone: string, after: Date): Date {
  const today = localDateKey(after, timezone);
  for (let n = 0; n <= 8; n++) {
    const date = addDaysToKey(today, n);
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (days.length && !days.includes(weekday)) continue;
    try {
      const instant = localInstant(date, time, timezone);
      if (instant > after) return instant;
    } catch { /* Skip a nonexistent DST wall-clock slot. */ }
  }
  throw AppError.validation("Could not calculate the next reminder time.");
}

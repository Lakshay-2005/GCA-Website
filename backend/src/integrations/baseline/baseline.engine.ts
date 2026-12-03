import type {
  BaselineInput,
  BaselineProvider,
  BaselineResult,
  BaselineWindow,
  ChannelDeviation,
  ChannelRange,
  DayBlock,
  DeviationLevel,
} from "./baseline.provider";

/**
 * Personal baseline from heart rate and SpO₂ only.
 *
 * This is the part of the research pipeline (ml/) that the current hardware can
 * feed: a robust per-person "usual range" (median and MAD) over the last
 * `requiredDays` complete local days, split by time of day, compared with the
 * last hour. The deep-learning detector in ml/ also needs movement, a signal
 * quality score and an off-wrist flag, which the wristband does not send yet
 * (see docs/ML_BASELINE.md).
 */
const WINDOWS_PER_DAY = 96;
const MIN_DAY_COVERAGE = 0.8; // a day counts when ≥ 80 % of its 15-minute windows have data
const MIN_HR_PER_WINDOW = 5;
const MIN_SPO2_PER_WINDOW = 3;
/** Floors stop a very steady elder's tiny MAD from turning normal noise into "unusual". */
const SPREAD_FLOOR = { hr: 2, spo2: 0.7 } as const;
const MAD_TO_SD = 1.4826;
const CURRENT_WINDOW_MS = 60 * 60_000;
const WATCH_Z = 2;
const UNUSUAL_Z = 3;
const BLOCKS: DayBlock[] = ["night", "morning", "afternoon", "evening"];

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function range(values: number[], floor: number): ChannelRange | null {
  if (values.length < 10) return null;
  const m = median(values);
  const mad = median(values.map((v) => Math.abs(v - m)));
  return { median: m, spread: Math.max(mad * MAD_TO_SD, floor), windows: values.length };
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function localParts(date: Date, timeZone: string): { day: string; hour: number } {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
    formatters.set(timeZone, f);
  }
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

export function blockOfHour(hour: number): DayBlock {
  return hour < 6 ? "night" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
}

function toBlockRanges(windows: BaselineWindow[], timeZone: string) {
  const hr: Record<DayBlock, number[]> = { night: [], morning: [], afternoon: [], evening: [] };
  const sp: Record<DayBlock, number[]> = { night: [], morning: [], afternoon: [], evening: [] };
  for (const w of windows) {
    const b = blockOfHour(localParts(w.start, timeZone).hour);
    if (w.hrMedian !== null && w.hrCount >= MIN_HR_PER_WINDOW) hr[b].push(w.hrMedian);
    if (w.spo2Median !== null && w.spo2Count >= MIN_SPO2_PER_WINDOW) sp[b].push(w.spo2Median);
  }
  return Object.fromEntries(
    BLOCKS.map((b) => [b, { heartRate: range(hr[b], SPREAD_FLOOR.hr), spo2: range(sp[b], SPREAD_FLOOR.spo2) }]),
  ) as Record<DayBlock, { heartRate: ChannelRange | null; spo2: ChannelRange | null }>;
}

function deviation(value: number | null, r: ChannelRange | null): ChannelDeviation | null {
  if (value === null || !r) return null;
  return { value, z: (value - r.median) / r.spread };
}

export const StatisticalBaselineProvider: BaselineProvider = {
  name: "statistical-14d",

  async evaluate(input: BaselineInput): Promise<BaselineResult> {
    const { timeZone, now, requiredDays } = input;
    const today = localParts(now, timeZone).day;

    // Group windows by local day; today is incomplete so it never counts toward the baseline.
    const byDay = new Map<string, BaselineWindow[]>();
    for (const w of input.windows) {
      const day = localParts(w.start, timeZone).day;
      if (day >= today) continue;
      (byDay.get(day) ?? byDay.set(day, []).get(day)!).push(w);
    }
    const qualified = [...byDay.entries()]
      .filter(([, ws]) => ws.filter((w) => w.hrMedian !== null && w.hrCount >= MIN_HR_PER_WINDOW).length >= WINDOWS_PER_DAY * MIN_DAY_COVERAGE)
      .map(([day]) => day)
      .sort();

    if (qualified.length < requiredDays) {
      return {
        state: "collecting",
        qualifiedDays: qualified.length,
        requiredDays,
        message: `Learning this person's usual range: ${qualified.length} of ${requiredDays} days collected.`,
      };
    }

    // Rolling window: the newest `requiredDays` qualifying days; older days drop off.
    const used = new Set(qualified.slice(-requiredDays));
    const calibration = [...used].flatMap((d) => byDay.get(d)!);
    const baseline = toBlockRanges(calibration, timeZone);

    // Compare the last hour with the usual range for that time of day.
    const recent = input.windows.filter((w) => w.start.getTime() >= now.getTime() - CURRENT_WINDOW_MS - 15 * 60_000 && w.start <= now);
    const hrVals = recent.filter((w) => w.hrMedian !== null && w.hrCount >= MIN_HR_PER_WINDOW).map((w) => w.hrMedian!);
    const spVals = recent.filter((w) => w.spo2Median !== null && w.spo2Count >= MIN_SPO2_PER_WINDOW).map((w) => w.spo2Median!);
    const latest = recent.at(-1);
    if (!latest || hrVals.length + spVals.length === 0) {
      return {
        state: "ready",
        qualifiedDays: qualified.length,
        requiredDays,
        baseline,
        message: "Usual range is ready. There is not enough recent data to compare against it right now.",
      };
    }

    const block = blockOfHour(localParts(latest.start, timeZone).hour);
    const hr = deviation(hrVals.length >= 2 ? median(hrVals) : null, baseline[block].heartRate);
    const sp = deviation(spVals.length >= 2 ? median(spVals) : null, baseline[block].spo2);
    // Heart rate: either direction. SpO₂: only a drop matters.
    const worst = Math.max(hr ? Math.abs(hr.z) : 0, sp ? -sp.z : 0);
    const level: DeviationLevel = worst >= UNUSUAL_Z ? "unusual" : worst >= WATCH_Z ? "watch" : "usual";

    return {
      state: "ready",
      qualifiedDays: qualified.length,
      requiredDays,
      baseline,
      current: { block, heartRate: hr, spo2: sp, level },
      message:
        level === "usual"
          ? "The last hour is within this person's usual range for this time of day."
          : "The last hour is outside this person's usual range for this time of day. This is a prompt to check in, not a diagnosis.",
    };
  },
};

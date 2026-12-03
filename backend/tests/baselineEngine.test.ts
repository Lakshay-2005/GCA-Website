import { describe, expect, it } from "vitest";
import { StatisticalBaselineProvider, blockOfHour } from "../src/integrations/baseline/baseline.engine";
import type { BaselineWindow } from "../src/integrations/baseline/baseline.provider";

const TZ = "UTC";
const NOW = new Date("2026-03-20T14:10:00Z");
const DAY = 86_400_000;

/** Full local days ending yesterday, one window per 15 minutes, HR 70±noise, SpO2 96. */
function days(n: number, opts: { skipEvery?: number } = {}): BaselineWindow[] {
  const out: BaselineWindow[] = [];
  const startOfToday = Date.UTC(2026, 2, 20);
  for (let d = n; d >= 1; d--) {
    for (let i = 0; i < 96; i++) {
      if (opts.skipEvery && i % opts.skipEvery === 0) continue;
      out.push({
        start: new Date(startOfToday - d * DAY + i * 15 * 60_000),
        hrCount: 40,
        hrMedian: 70 + ((i * 7) % 5) - 2,
        spo2Count: 40,
        spo2Median: 96 + ((i * 3) % 3 === 0 ? 0 : -0),
      });
    }
  }
  return out;
}

function recent(hr: number, spo2: number): BaselineWindow[] {
  return [0, 1, 2, 3].map((k) => ({
    start: new Date(NOW.getTime() - (4 - k) * 15 * 60_000 - 5 * 60_000),
    hrCount: 40,
    hrMedian: hr,
    spo2Count: 40,
    spo2Median: spo2,
  }));
}

const evaluate = (windows: BaselineWindow[], requiredDays = 14) =>
  StatisticalBaselineProvider.evaluate({ elderId: "e1", timeZone: TZ, now: NOW, requiredDays, windows });

describe("StatisticalBaselineProvider", () => {
  it("is collecting until enough complete days exist, and reports progress", async () => {
    const r = await evaluate(days(5));
    expect(r.state).toBe("collecting");
    expect(r.qualifiedDays).toBe(5);
    expect(r.baseline).toBeUndefined();
  });

  it("does not count days with under 80% window coverage", async () => {
    const r = await evaluate(days(14, { skipEvery: 4 })); // 25% of windows missing
    expect(r.state).toBe("collecting");
    expect(r.qualifiedDays).toBe(0);
  });

  it("is ready after 14 qualifying days and says usual for a normal hour", async () => {
    const r = await evaluate([...days(14), ...recent(70, 96)]);
    expect(r.state).toBe("ready");
    expect(r.current?.level).toBe("usual");
    expect(r.baseline?.afternoon.heartRate?.median).toBeCloseTo(70, 0);
  });

  it("flags a clearly raised heart rate and a clear SpO2 drop", async () => {
    const hi = await evaluate([...days(14), ...recent(95, 96)]);
    expect(hi.current?.level).toBe("unusual");
    expect(hi.current?.heartRate?.z).toBeGreaterThan(3);
    const lo = await evaluate([...days(14), ...recent(70, 90)]);
    expect(lo.current?.level).toBe("unusual");
  });

  it("ignores a higher SpO2 and never counts today toward the baseline", async () => {
    const r = await evaluate([...days(13), ...recent(70, 99)]);
    expect(r.state).toBe("collecting"); // 13 complete days; today's partial data is not a day
    const ok = await evaluate([...days(14), ...recent(70, 99)]);
    expect(ok.current?.level).toBe("usual");
  });

  it("uses a rolling window: a configurable shorter requirement works", async () => {
    const r = await evaluate([...days(3), ...recent(70, 96)], 3);
    expect(r.state).toBe("ready");
  });

  it("maps hours to blocks", () => {
    expect([0, 5, 6, 11, 12, 17, 18, 23].map(blockOfHour)).toEqual(["night", "night", "morning", "morning", "afternoon", "afternoon", "evening", "evening"]);
  });
});

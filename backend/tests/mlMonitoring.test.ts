import { describe, expect, it } from "vitest";
import { deviceWarnings, histogram, psi, summariseDay, type Minute } from "../src/services/mlMonitoring.service";
import reference from "../src/integrations/ml/reference-distribution.json";

const day = (fn: (i: number) => Partial<Minute>): Minute[] =>
  Array.from({ length: 1440 }, (_, i) => ({ t: 1_700_006_400 + i * 60, q: 90, acc: 0.01, off: false, ...fn(i) }));

describe("summariseDay", () => {
  it("counts a clean, still, fully worn day as all usable", () => {
    const s = summariseDay(day(() => ({})));
    expect(s.coverage).toBe(1);
    expect(s.windows).toBe(96);
    expect(s.qualityRejectedShare).toBe(0);
    expect(s.usableStillWindows).toBe(96);
    expect(s.offWristShare).toBe(0);
    expect(s.qualityP50).toBe(90);
  });

  it("rejects windows where fewer than 70 % of minutes reach quality 80", () => {
    // first half of the day: quality 60 -> rejected; second half: active (not still)
    const s = summariseDay(day((i) => (i < 720 ? { q: 60 } : { acc: 0.2 })));
    expect(s.qualityRejectedShare).toBe(0.5);
    expect(s.usableStillWindows).toBe(0);
  });

  it("does not count off-wrist time as still", () => {
    const s = summariseDay(day(() => ({ off: true, acc: 0.001 })));
    expect(s.offWristShare).toBe(1);
    expect(s.usableStillWindows).toBe(0);
    expect(s.qualityP50).toBeNull();
  });
});

describe("psi", () => {
  it("is ~0 for the reference itself and large for a shifted sample", () => {
    const ref = reference.inputs.hr;
    expect(psi(ref.p, ref.p.map((p) => Math.round(p * 10000)))).toBeLessThan(0.01);
    const shifted = histogram(Array.from({ length: 5000 }, (_, i) => 95 + (i % 20)), ref.edges);
    expect(psi(ref.p, shifted)!).toBeGreaterThan(0.25);
  });

  it("returns null with no data", () => {
    expect(psi([0.5, 0.5], [0, 0])).toBeNull();
  });

  it("puts values on the right edge into the last bin", () => {
    expect(histogram([0, 0.04, 0.05, 1], [0, 0.05, 1])).toEqual([2, 2]);
  });
});

describe("deviceWarnings", () => {
  const ok = { windows: 96, qualityRejectedShare: 0.1, usableStillWindows: 20, minutesWithData: 1440 };
  it("warns when more than half of recent windows fail the quality cutoff", () => {
    const w = deviceWarnings(Array(7).fill({ ...ok, qualityRejectedShare: 0.6 }));
    expect(w.map((x) => x.code)).toContain("quality_rejected");
  });
  it("warns when 14 days give fewer than 120 usable still windows", () => {
    expect(deviceWarnings(Array(14).fill({ ...ok, usableStillWindows: 5 })).map((x) => x.code)).toEqual(["too_few_still_windows"]);
    expect(deviceWarnings(Array(13).fill({ ...ok, usableStillWindows: 5 }))).toEqual([]);
    expect(deviceWarnings(Array(14).fill(ok))).toEqual([]);
  });
});

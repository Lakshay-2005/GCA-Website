import { describe, expect, it } from "vitest";
import { createVad, encodeWav } from "../src/hooks/useSageAudio";

describe("Pulse audio format", () => {
  it("resamples a second of 48 kHz audio into mono 16 kHz PCM WAV", async () => {
    const blob = encodeWav([new Float32Array(24000).fill(0.25), new Float32Array(24000).fill(-0.25)], 48000);
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result as ArrayBuffer); r.onerror = reject; r.readAsArrayBuffer(blob); });
    const view = new DataView(bytes);
    expect(blob.type).toBe("audio/wav"); expect(bytes.byteLength).toBe(32044);
    expect(view.getUint32(24, true)).toBe(16000); expect(view.getUint16(22, true)).toBe(1); expect(view.getUint16(34, true)).toBe(16);
    expect(view.getInt16(44, true)).toBeGreaterThan(0); expect(view.getInt16(44 + 16000, true)).toBeLessThan(0);
  });
});

describe("end-of-turn detection", () => {
  const CHUNK = 2048 / 48000 * 1000; // ~43 ms, as delivered by the capture worklet
  const run = (vad: ReturnType<typeof createVad>, rms: number, ms: number) => {
    let d = "continue"; for (let t = 0; t < ms && d === "continue"; t += CHUNK) d = vad.push(rms, CHUNK); return d;
  };

  it("does not end the turn on a tap/auto-gain burst followed by quiet (the old 1-second close)", () => {
    const vad = createVad();
    expect(run(vad, 0.05, 300)).toBe("continue"); // mic-open burst
    expect(run(vad, 0.004, 4000)).toBe("continue"); // elder is thinking
    expect(run(vad, 0.08, 1500)).toBe("continue"); // now speaks
    expect(run(vad, 0.004, 2500)).toBe("end");
  });

  it("keeps listening while the elder pauses briefly mid-sentence", () => {
    const vad = createVad();
    run(vad, 0.005, 600); run(vad, 0.08, 1000);
    expect(run(vad, 0.005, 1000)).toBe("continue");
    expect(run(vad, 0.08, 800)).toBe("continue");
  });

  it("ignores steady room noise and gives up without sending after 12 s of no speech", () => {
    const vad = createVad();
    expect(run(vad, 0.03, 13000)).toBe("nospeech"); // fan noise, learned as the floor
  });
});

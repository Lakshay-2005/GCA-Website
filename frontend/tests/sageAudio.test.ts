import { describe, expect, it } from "vitest";
import { encodeWav } from "../src/hooks/useSageAudio";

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

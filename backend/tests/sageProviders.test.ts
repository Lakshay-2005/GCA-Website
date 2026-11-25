import { afterEach, describe, expect, it, vi } from "vitest";
import { planTurn, synthesise, transcribeWav } from "../src/integrations/sage/sage.providers";

afterEach(() => vi.unstubAllGlobals());
describe("Sage provider contracts", () => {
  it("uses multilingual Pulse and Hindi on the unified transcription endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ transcription: "कल शाम आठ बजे" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await transcribeWav(Buffer.from("audio fixture"), "HI")).toBe("कल शाम आठ बजे");
    expect(fetchMock.mock.calls[0]?.[0]).toContain("model=pulse&language=hi");
    expect(fetchMock.mock.calls[0]?.[1].headers["Content-Type"]).toBe("application/octet-stream");
  });
  it("uses Pro TTS with binary audio and rejects a provider failure", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(new Uint8Array([1, 2]), { headers: { "Content-Type": "audio/mpeg" } })).mockResolvedValueOnce(new Response("unavailable", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await synthesise("नमस्ते", "HI", 0.9)).length).toBe(2);
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body).model).toBe("lightning_v3.1_pro");
    await expect(synthesise("hello", "EN", 0.9)).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });
  it("rejects an unrecognised model action before it can reach application services", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"action":"EXECUTE_SQL"}' }] } }] }))));
    await expect(planTurn([{ role: "user", parts: [{ text: "hello" }] }], {})).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });
});

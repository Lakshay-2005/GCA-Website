import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/integrations/sage/sage.config", () => ({ sageConfig: { SAGE_ENABLED: "true", GEMINI_API_KEY: "k", SMALLEST_API_KEY: "k", GEMINI_MODEL: "primary-model" } }));
import { planTurn } from "../src/integrations/sage/sage.providers";

const plan = (reply: string) => ({ action: "CHAT", reply, text: "", date: "", time: "", repeat: "NONE", daysOfWeek: [], language: "", mode: "" });
const ok = (reply: string) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(plan(reply)) }] } }] }), { status: 200 });
const later = <T>(ms: number, value: () => T, signal?: AbortSignal | null) => new Promise<T>((resolve, reject) => {
  const t = setTimeout(() => resolve(value()), ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); reject(new DOMException("aborted", "AbortError")); });
});
afterEach(() => vi.unstubAllGlobals());

describe("hedged Gemini request", () => {
  it("uses the backup when the main model is slow, and cancels the slow one", async () => {
    let aborted = false;
    vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => {
      if (url.includes("primary-model")) { init.signal?.addEventListener("abort", () => { aborted = true; }); return later(5000, () => ok("slow"), init.signal); }
      return later(100, () => ok("backup"), init.signal);
    }));
    const t = Date.now();
    expect((await planTurn([], {})).reply).toBe("backup");
    expect(Date.now() - t).toBeLessThan(3000);
    expect(aborted).toBe(true);
  });

  it("switches to the backup immediately when the main model is busy", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => url.includes("primary-model")
      ? later(50, () => new Response("{}", { status: 503 }), init.signal) : later(50, () => ok("backup"), init.signal)));
    const t = Date.now();
    expect((await planTurn([], {})).reply).toBe("backup");
    expect(Date.now() - t).toBeLessThan(1000);
  });

  it("uses the main model when it answers in time, without calling the backup", async () => {
    let signal: AbortSignal | null | undefined;
    const f = vi.fn((_url: string, init: RequestInit) => { signal = init.signal; return later(100, () => ok("primary"), init.signal); });
    vi.stubGlobal("fetch", f);
    expect((await planTurn([], {})).reply).toBe("primary");
    expect(f).toHaveBeenCalledOnce();
    expect(signal?.aborted).toBe(false); // the winner's body must stay readable
  });
});

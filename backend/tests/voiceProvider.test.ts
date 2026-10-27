import { describe, expect, it } from "vitest";
import { getVoiceProvider } from "../src/integrations/voice/voice.provider";

describe("mock voice provider", () => {
  const provider = getVoiceProvider();

  it("classifies English health queries", async () => {
    expect((await provider.classify("What is my heart rate?", "EN")).intent).toBe("GET_HEART_RATE");
    expect((await provider.classify("What is my oxygen level?", "EN")).intent).toBe("GET_SPO2");
  });

  it("classifies Hindi and Hinglish equivalents to the same intent", async () => {
    expect((await provider.classify("मेरा हार्ट रेट क्या है?", "HI")).intent).toBe("GET_HEART_RATE");
    expect((await provider.classify("Mera heart rate kya hai?", "EN")).intent).toBe("GET_HEART_RATE");
  });

  it("classifies emergency phrases as TRIGGER_SOS", async () => {
    expect((await provider.classify("I need help", "EN")).intent).toBe("TRIGGER_SOS");
    expect((await provider.classify("Mujhe help chahiye", "EN")).intent).toBe("TRIGGER_SOS");
  });

  it("falls back to UNKNOWN for unsupported phrases", async () => {
    expect((await provider.classify("Tell me a joke", "EN")).intent).toBe("UNKNOWN");
  });
});

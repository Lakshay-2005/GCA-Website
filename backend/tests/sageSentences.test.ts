import { describe, expect, it } from "vitest";
import { splitSentences } from "../src/services/sage.service";

describe("reply audio is split for fast first playback", () => {
  it("splits English and Hindi sentences and merges short ones", () => {
    expect(splitSentences("Hello. I hope you slept well last night. What would you like to talk about today?"))
      .toEqual(["Hello. I hope you slept well last night.", "What would you like to talk about today?"]);
    expect(splitSentences("नमस्ते देवेंद्र जी, आज आप कैसा महसूस कर रहे हैं? मैं यहाँ आपकी बात सुनने के लिए हूँ।")).toHaveLength(2);
  });
  it("keeps at most four parts and never returns nothing", () => {
    expect(splitSentences(Array(10).fill("This is one complete sentence here.").join(" "))).toHaveLength(4);
    expect(splitSentences("ok")).toEqual(["ok"]);
  });
});

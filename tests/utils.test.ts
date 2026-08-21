import { describe, expect, it } from "vitest";
import { cn, timeAgo, formatTime } from "@/lib/utils";

describe("cn", () => {
  it("joins truthy class names and drops falsy ones", () => {
    expect(cn("a", false && "b", "c")).toBe("a c");
  });
});

describe("timeAgo", () => {
  it("describes a recent timestamp as 'just now'", () => {
    expect(timeAgo(new Date())).toBe("just now");
  });

  it("returns 'never' for a null timestamp", () => {
    expect(timeAgo(null)).toBe("never");
  });

  it("pluralizes minutes correctly", () => {
    expect(timeAgo(new Date(Date.now() - 2 * 60 * 1000))).toBe("2 minutes ago");
    expect(timeAgo(new Date(Date.now() - 1 * 60 * 1000))).toBe("1 minute ago");
  });
});

describe("formatTime", () => {
  it("returns an em dash placeholder for a null value", () => {
    expect(formatTime(null)).toBe("—");
  });
});

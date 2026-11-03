import { describe, expect, it } from "vitest";
import { hashPassword, needsRehash, verifyPassword } from "../src/utils/password";

describe("password hashing", () => {
  it("hashes a password and verifies the correct plaintext", async () => {
    const hash = await hashPassword("correct-horse-battery-staple-9");
    expect(hash).not.toEqual("correct-horse-battery-staple-9");
    await expect(verifyPassword("correct-horse-battery-staple-9", hash)).resolves.toBe(true);
  });

  it("rejects an incorrect plaintext password", async () => {
    const hash = await hashPassword("correct-horse-battery-staple-9");
    await expect(verifyPassword("wrong-password", hash)).resolves.toBe(false);
  });
});

describe("needsRehash", () => {
  it("flags hashes made with a different cost and accepts the current cost", async () => {
    const bcrypt = await import("bcryptjs");
    const legacy = await bcrypt.hash("pw-legacy-cost", 12);
    expect(needsRehash(legacy)).toBe(true);
    expect(needsRehash(await hashPassword("pw-current-cost"))).toBe(false);
    expect(needsRehash("not-a-bcrypt-hash")).toBe(false);
  });
});

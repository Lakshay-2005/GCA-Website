import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/utils/password";

describe("password hashing", () => {
  it("hashes a password and verifies the correct plaintext", async () => {
    const hash = await hashPassword("Password123!");
    expect(hash).not.toEqual("Password123!");
    await expect(verifyPassword("Password123!", hash)).resolves.toBe(true);
  });

  it("rejects an incorrect plaintext password", async () => {
    const hash = await hashPassword("Password123!");
    await expect(verifyPassword("wrong-password", hash)).resolves.toBe(false);
  });
});

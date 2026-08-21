import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Integration tests hit a real network DB and hash real passwords (bcrypt, 12 rounds) several
    // times per test — the 5s default is too tight for multi-step workflow tests.
    testTimeout: 20000,
  },
});

import { defineConfig } from "vitest/config";

/**
 * Tests are hermetic: every setting is supplied here, so backend/.env (which may
 * point at a shared or production database) is never used. dotenv does not
 * override variables that are already set.
 *
 * Integration tests need a disposable PostgreSQL database:
 *   TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/gca_test
 * CI provides one as a service container (.github/workflows/ci.yml).
 */
const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/gca_test";

export default defineConfig({
  test: {
    environment: "node",
    // Integration suites invoke global workers against one shared database.
    fileParallelism: false,
    include: ["tests/**/*.test.ts"],
    testTimeout: 20000,
    env: {
      NODE_ENV: "test",
      DATABASE_URL: testDatabaseUrl,
      JWT_ACCESS_SECRET: "test-access-secret-not-for-production-use-000000",
      JWT_REFRESH_SECRET: "test-refresh-secret-not-for-production-use-11111",
      TELEMETRY_MODE: "mock",
      CAREGIVER_ACK_TIMEOUT_MS: "60000",
      TRUSTED_CONTACT_ESCALATION_TIMEOUT_MS: "300000",
      NOTIFICATION_SMS_PROVIDER: "mock",
      NOTIFICATION_MAX_ATTEMPTS: "3",
      ML_SERVICE_URL: "http://ml.test",
      ML_SERVICE_TOKEN: "test-ml-token-0123456789",
      LOG_LEVEL: "silent",
    },
  },
});

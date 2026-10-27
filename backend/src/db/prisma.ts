import { PrismaClient } from "@prisma/client";
import { isProduction, isTest } from "../config/env";

/** Prevents duplicate PrismaClient instances during dev hot-reload. */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    // Expected unique-constraint conflicts (idempotency) are handled in code; tests keep logs quiet.
    log: isTest ? [] : ["warn", "error"],
  });

if (!isProduction) {
  globalForPrisma.prisma = prisma;
}

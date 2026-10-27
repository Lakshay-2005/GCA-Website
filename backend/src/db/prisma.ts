import { PrismaClient } from "@prisma/client";
import { isProduction } from "../config/env";

/** Prevents duplicate PrismaClient instances during dev hot-reload. */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: isProduction ? ["error", "warn"] : ["warn", "error"],
  });

if (!isProduction) {
  globalForPrisma.prisma = prisma;
}

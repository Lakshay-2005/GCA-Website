import { createServer } from "http";
import { createApp } from "./app";
import { env } from "./config/env";
import { logger } from "./utils/logger";
import { initRealtime } from "./realtime/socket";
import { startBackgroundJobs } from "./jobs";
import { prisma } from "./db/prisma";

async function main() {
  const app = createApp();
  const httpServer = createServer(app);

  initRealtime(httpServer);
  startBackgroundJobs();

  httpServer.listen(env.PORT, () => {
    logger.info(`GCA backend listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    httpServer.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.error({ err }, "Failed to start GCA backend");
  process.exit(1);
});

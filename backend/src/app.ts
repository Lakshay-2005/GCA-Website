import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import pinoHttp from "pino-http";
import { env } from "./config/env";
import { logger } from "./utils/logger";
import v1Routes from "./routes/v1";
import { errorMiddleware, notFoundMiddleware } from "./middleware/error.middleware";
import { generalApiRateLimiter } from "./middleware/rateLimit.middleware";

export function createApp() {
  const app = express();

  // This API is intentionally consumed cross-origin by the separately-hosted
  // frontend (different port in dev, different subdomain in production), so
  // Helmet's default same-origin Cross-Origin-Resource-Policy must be relaxed
  // to cross-origin — otherwise the browser blocks the response even when CORS allows it.
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));
  app.use(compression());
  app.use(express.json({ limit: "1mb" }));
  app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === `${env.API_BASE_PATH}/health` } }));
  app.use(generalApiRateLimiter);

  app.use(env.API_BASE_PATH, v1Routes);

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}

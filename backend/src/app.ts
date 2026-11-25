import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import pinoHttp from "pino-http";
import { corsOrigins, env, trustProxySetting } from "./config/env";
import { logger } from "./utils/logger";
import v1Routes from "./routes/v1";
import { errorMiddleware, notFoundMiddleware } from "./middleware/error.middleware";
import { generalApiRateLimiter } from "./middleware/rateLimit.middleware";

export function createApp() {
  const app = express();
  app.set("trust proxy", trustProxySetting());
  app.disable("x-powered-by");

  // This API is intentionally consumed cross-origin by the separately-hosted
  // frontend (different port in dev, different subdomain in production), so
  // Helmet's default same-origin Cross-Origin-Resource-Policy must be relaxed
  // to cross-origin — otherwise the browser blocks the response even when CORS allows it.
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(cors({ origin: corsOrigins, credentials: true }));
  // Streamed voice replies (NDJSON) must reach the browser as they are written.
  app.use(compression({ filter: (req, res) => !String(res.getHeader("Content-Type") ?? "").includes("ndjson") && compression.filter(req, res) }));
  app.use(express.json({ limit: "100kb" }));
  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === `${env.API_BASE_PATH}/health` },
      // Log method and path only: query strings can carry webhook secrets.
      serializers: { req: (req: { method?: string; url?: string }) => ({ method: req.method, url: String(req.url ?? "").split("?")[0] }) },
    }),
  );
  app.use(generalApiRateLimiter);

  app.use(env.API_BASE_PATH, v1Routes);

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}

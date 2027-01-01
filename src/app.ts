import cors from "cors";
import express from "express";
import { ENV } from "./config/env.js";
import { errorHandler, notFound } from "./middlewares/error.middleware.js";
import { withSettings } from "./middlewares/settings.middleware.js";
import adminRouter from "./routes/admin.route.js";
import authRouter from "./routes/auth.route.js";
import billingRouter from "./routes/billing.route.js";
import siteRouter from "./routes/site.route.js";
import usageRouter from "./routes/usage.route.js";
import healthRouter from "./routes/health.route.js";
import internalRouter from "./routes/internal.route.js";
import jobRouter from "./routes/job.route.js";
import powerRouter from "./routes/power.route.js";
import keysRouter from "./routes/keys.route.js";
import v1Router from "./routes/v1.route.js";
import { trackUse } from "./services/activity.js";

export const createApp = () => {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", ENV.TRUST_PROXY); // req.ip = the visitor, not nginx
  app.use(cors({ origin: ENV.CORS_ORIGIN }));
  // JSON only. Multipart uploads are NOT parsed here: they are streamed through to media-service.
  app.use(express.json({ limit: "1mb" }));

  if (ENV.NODE_ENV !== "test") {
    app.use((req, res, next) => {
      const started = Date.now();
      res.on("finish", () => {
        if (req.path !== "/api/jobs/stream") {
          // Without what follows the "?": links to videos carry a login there
          console.log(`[bff] ${req.method} ${req.originalUrl.split("?")[0]} ${res.statusCode} ${Date.now() - started}ms`);
        }
      });
      next();
    });
  }

  app.use(trackUse);
  app.use("/api/health", healthRouter);
  app.use("/api/power", powerRouter); // the power switch only, see requirePowerKey
  app.use("/internal", internalRouter); // job-service only, see requireInternalKey
  app.use("/api", withSettings);
  app.use("/api/auth", authRouter);
  app.use("/api/jobs", jobRouter);
  app.use("/api/usage", usageRouter);
  app.use("/api/site", siteRouter);
  app.use("/api/billing", billingRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/keys", keysRouter);
  app.use("/v1", withSettings, v1Router); // the developer API, with an API key instead of a login

  app.use("/api", notFound);
  app.use(errorHandler);
  return app;
};

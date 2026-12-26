import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import { createVideo, deleteVideo, getApiUsage, getVideo, getVideoContent, listVideos } from "../controllers/v1/videos.controller.js";
import { requireApiKey } from "../middlewares/apiKey.middleware.js";
import { readJobOptions } from "../middlewares/validateJobOptions.middleware.js";
import { apiError } from "../utils/apiError.js";

const options = (req: Request, res: Response, next: NextFunction) => {
  const parsed = readJobOptions(req.query);
  if (typeof parsed === "string") return apiError(res, 400, "invalid_request", parsed);
  res.locals.jobOptions = parsed;
  next();
};

const router = Router();
router.use(requireApiKey);

router.post("/videos", options, createVideo);
router.get("/videos", listVideos);
router.get("/videos/:id", getVideo);
router.get("/videos/:id/content", getVideoContent);
router.delete("/videos/:id", deleteVideo);
router.get("/usage", getApiUsage);
router.use((req, res) => apiError(res, 404, "not_found", `No route for ${req.method} ${req.baseUrl}${req.path}`));

export default router;

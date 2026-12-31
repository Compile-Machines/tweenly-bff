import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { jobService } from "../../clients/jobService.client.js";
import { ENV } from "../../config/env.js";
import { getActivity as currentActivity } from "../../services/activity.js";

/** Only the power switch (tweenly-infra) knows this key. Without POWER_KEY the route doesn't exist. */
export const requirePowerKey = (req: Request, res: Response, next: NextFunction) => {
  if (!ENV.POWER_KEY) return res.status(404).json({ message: "The power switch is not set up" });
  const expected = Buffer.from(ENV.POWER_KEY);
  const given = Buffer.from(String(req.headers["x-power-key"] ?? ""));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return res.status(401).json({ message: "Not allowed" });
  next();
};

interface ActivityResponse {
  /** Videos being made right now. */
  running: number;
  uploads: number;
  idleSeconds: number;
}

/** GET /api/power/activity: may the server go to sleep? 503 when that can't be known. */
export const getActivity = async (_req: Request, res: Response<ActivityResponse | { message: string }>) => {
  try {
    const { processing } = await jobService.adminOverview();
    return res.status(200).json({ running: processing, ...currentActivity() });
  } catch {
    return res.status(503).json({ message: "job-service does not answer" });
  }
};

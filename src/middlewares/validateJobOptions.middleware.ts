import type { NextFunction, Request, Response } from "express";

export interface JobOptions {
  factor: number;
  mode: "flow" | "blend";
  /** Comma-separated clean-up steps, or undefined for none. */
  preprocess?: string;
}

export const PREPROCESS_STEPS = ["denoise", "deband", "sharpen"] as const;

/** The options as given in the address, or what is wrong with them. */
export const readJobOptions = (query: Request["query"]): JobOptions | string => {
  const factor = Number(query.factor ?? 2);
  const mode = String(query.mode ?? "flow");
  if (!Number.isInteger(factor) || factor < 2 || factor > 8) return "factor must be a whole number from 2 to 8";
  if (mode !== "flow" && mode !== "blend") return "mode must be 'flow' or 'blend'";

  const steps = String(query.preprocess ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (steps.some((s) => !(PREPROCESS_STEPS as readonly string[]).includes(s))) {
    return `preprocess must be a comma-separated list of: ${PREPROCESS_STEPS.join(", ")}`;
  }
  return { factor, mode, preprocess: [...new Set(steps)].join(",") || undefined };
};

/**
 * Validates ?factor and ?mode BEFORE the upload starts streaming, so a bad request fails in
 * milliseconds instead of after uploading a whole video. Puts the parsed values on res.locals.jobOptions.
 */
export const validateJobOptions = (req: Request, res: Response, next: NextFunction) => {
  const options = readJobOptions(req.query);
  if (typeof options === "string") return res.status(400).json({ message: options });
  res.locals.jobOptions = options;
  next();
};

/** Rejects non-numeric :job_id params with 400 instead of passing them to the services. */
export const validateJobId = (req: Request, res: Response, next: NextFunction) => {
  const jobId = Number(req.params.job_id);
  if (!Number.isInteger(jobId) || jobId < 1) {
    return res.status(400).json({ message: "job_id must be a positive integer" });
  }
  res.locals.jobId = jobId;
  next();
};

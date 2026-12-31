import type { Request, Response } from "express";
import { jobService } from "../../clients/jobService.client.js";
import type { Identity } from "../../middlewares/identity.middleware.js";
import { loadOwnedJob } from "../../utils/ownedJob.js";
import { forwardServiceError } from "../../utils/forwardServiceError.js";
import { sendVideo } from "../../utils/sendVideo.js";
import { outputFileName, toJobDetailView, toJobView } from "../../utils/toJobView.js";
import type * as dto from "./dto/get.dto.js";

export const getJobs = async (
  req: Request<unknown, unknown, unknown, dto.getJobs.query>,
  res: Response<dto.getJobs.response | dto.getJobs.error>,
) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50) || 50));
  const activeOnly = req.query.activeOnly === "true";
  try {
    const identity: Identity = res.locals.identity;
    const jobs = await jobService.listJobs(identity.owner, limit, activeOnly);
    return res.status(200).json({ message: "Jobs retrieved", jobs: jobs.map(toJobView) });
  } catch (err) {
    return forwardServiceError(err, res, "Could not load jobs");
  }
};

/** One browser request, two job-service calls in parallel, one merged response: classic BFF aggregation. */
export const getJob = async (req: Request, res: Response<dto.getJob.response | dto.getJob.error>) => {
  const jobId: number = res.locals.jobId;
  try {
    const job = await loadOwnedJob(jobId, res);
    if (!job) return;
    const chunks = await jobService.getChunks(jobId);
    return res.status(200).json({ message: "Job retrieved", job: toJobDetailView(job, chunks) });
  } catch (err) {
    return forwardServiceError(err, res, "Could not load job");
  }
};

export const downloadJob = async (req: Request, res: Response<dto.downloadJob.error>) => {
  const jobId: number = res.locals.jobId;
  try {
    const job = await loadOwnedJob(jobId, res);
    if (!job) return;
    if (job.status !== "COMPLETED" || job.outputMediaId == null) {
      return res.status(409).json({ message: "The video is not ready yet" });
    }
    if (job.outputRemoved) return res.status(410).json({ message: "This file was removed to make room for newer videos" });

    const disposition = req.query.attachment ? "attachment" : "inline";
    return await sendVideo(req, res, job.outputMediaId, `${disposition}; filename="${outputFileName(job).replace(/"/g, "")}"`);
  } catch (err) {
    return forwardServiceError(err, res, "Could not download video");
  }
};

/** The uploaded video, to compare with the result. */
export const getSourceVideo = async (req: Request, res: Response<dto.downloadJob.error>) => {
  try {
    const job = await loadOwnedJob(res.locals.jobId as number, res);
    if (!job) return;
    if (job.sourceRemoved) return res.status(410).json({ message: "This file was removed to make room for newer videos" });
    return await sendVideo(req, res, job.sourceMediaId, "inline");
  } catch (err) {
    return forwardServiceError(err, res, "Could not load the original video");
  }
};

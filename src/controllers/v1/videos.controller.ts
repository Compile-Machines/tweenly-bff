import type { Request, Response } from "express";
import { jobService } from "../../clients/jobService.client.js";
import type { ServiceUsage } from "../../clients/jobService.client.js";
import { mediaService } from "../../clients/mediaService.client.js";
import type { Identity } from "../../middlewares/identity.middleware.js";
import type { JobOptions } from "../../middlewares/validateJobOptions.middleware.js";
import { duringUpload } from "../../services/activity.js";
import { notifyVideo } from "../../services/admin/notifyVideo.js";
import { apiError, forwardApiError } from "../../utils/apiError.js";
import { clientKey } from "../../utils/clientKey.js";
import { sendVideo } from "../../utils/sendVideo.js";
import { outputFileName } from "../../utils/toJobView.js";
import type { ServiceJob } from "../job/dto/shared.dto.js";

/** What developers get. The local engine (tweenly-engine, app/local_api.py) answers with exactly the same fields. */
export interface VideoView {
  id: string;
  status: "queued" | "processing" | "completed" | "failed" | "cancelled";
  progress: number;
  error: string | null;
  factor: number;
  mode: "flow" | "blend";
  preprocess: string[];
  source: { file_name: string; width: number; height: number; fps: number; duration_seconds: number };
  output: { fps: number; size_bytes: number | null; url: string } | null;
  created_at: string;
  /** The video and its result are removed after this. */
  expires_at: string | null;
}

const round = (value: number | null) => Math.round((value ?? 0) * 100) / 100;

export const toVideoView = (job: ServiceJob): VideoView => {
  const status = job.status === "MERGING" ? "processing" : (job.status.toLowerCase() as VideoView["status"]);
  return {
    id: String(job.id),
    status,
    progress: status === "completed" ? 100 : Math.min(99, job.progress ?? 0),
    error: job.errorMessage,
    factor: job.factor,
    mode: job.mode,
    preprocess: job.preprocess ? job.preprocess.split(",") : [],
    source: { file_name: job.fileName, width: job.width, height: job.height, fps: round(job.fpsValue), duration_seconds: round((job.durationMs ?? 0) / 1000) },
    output:
      status === "completed" && job.outputMediaId != null
        ? { fps: round(job.outputFpsValue), size_bytes: job.outputSizeBytes, url: `/v1/videos/${job.id}/content` }
        : null,
    created_at: job.createdAt,
    expires_at: job.expiresAt ?? null,
  };
};

/** Why this request can't be taken, known before the upload starts. job-service checks it all again. */
const refusal = (usage: ServiceUsage, factor: number): [status: number, code: string, message: string] | null => {
  if (usage.blocked) return [403, usage.blocked.code, usage.blocked.message];
  if (!usage.api.on) return [403, "paused", "The API is paused right now. Please try again later."];
  if (usage.plan !== "pro") return [403, "pro_required", "The API is part of Pro. You can also run the engine yourself for free."];
  if (factor > usage.limits.maxFactor) return [403, "plan_limit", `Your plan goes up to ${usage.limits.maxFactor}x.`];
  if (usage.activeJobs >= usage.limits.maxActive) return [409, "too_many_running", `You already have ${usage.activeJobs} videos processing. Wait for one to finish.`];
  if (usage.api.remainingSeconds <= 0) return [429, "quota_exceeded", "You've used today's API video time. More frees up during the next 24 hours."];
  return null;
};

/** POST /v1/videos?factor=4&mode=flow&preprocess=denoise with the video as the multipart field "file" */
export const createVideo = async (req: Request, res: Response) => {
  const { factor, mode, preprocess }: JobOptions = res.locals.jobOptions;
  const identity: Identity = res.locals.identity;
  const contentType = req.headers["content-type"];
  if (!contentType?.startsWith("multipart/form-data")) {
    return apiError(res, 400, "invalid_request", "Send the video as multipart/form-data in a field called file");
  }
  const key = clientKey(req);
  try {
    const no = refusal(await jobService.usage(identity.owner, key), factor);
    if (no) return apiError(res, ...no);
  } catch (err) {
    return forwardApiError(err, res, "Could not check your plan");
  }

  let mediaId: number;
  try {
    mediaId = (await duringUpload(() => mediaService.uploadStream(req, contentType, req.headers["content-length"]))).id;
  } catch (err) {
    return forwardApiError(err, res, "The upload failed");
  }
  try {
    const job = await jobService.createJob({ sourceMediaId: mediaId, factor, mode, preprocess, ownerId: identity.owner, clientKey: key, viaApi: true });
    void notifyVideo(job, identity.user, "pro");
    return res.status(201).json(toVideoView(job));
  } catch (err) {
    await mediaService.deleteMedia(mediaId).catch(() => undefined);
    return forwardApiError(err, res, "Could not start the video");
  }
};

/** Only this account's API videos. Anything else looks exactly like a missing one. */
const loadVideo = async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const job = Number.isInteger(id) && id > 0 && id <= 2_147_483_647 ? await jobService.getJob(id).catch(notFound) : null;
  if (job?.viaApi && job.ownerId === (res.locals.identity as Identity).owner) return job;
  apiError(res, 404, "not_found", `Video ${String(req.params.id).slice(0, 40)} not found`);
  return null;
};
const notFound = (err: unknown) => {
  if ((err as { response?: { status?: number } }).response?.status === 404) return null;
  throw err;
};

/** GET /v1/videos: the newest 100 */
export const listVideos = async (_req: Request, res: Response) => {
  try {
    const jobs = await jobService.listJobs((res.locals.identity as Identity).owner, 100, false, true);
    return res.status(200).json({ data: jobs.map(toVideoView) });
  } catch (err) {
    return forwardApiError(err, res, "Could not load your videos");
  }
};

/** GET /v1/videos/:id */
export const getVideo = async (req: Request, res: Response) => {
  try {
    const job = await loadVideo(req, res);
    return job && res.status(200).json(toVideoView(job));
  } catch (err) {
    return forwardApiError(err, res, "Could not load the video");
  }
};

/** GET /v1/videos/:id/content */
export const getVideoContent = async (req: Request, res: Response) => {
  try {
    const job = await loadVideo(req, res);
    if (!job) return;
    if (job.status !== "COMPLETED" || job.outputMediaId == null) return apiError(res, 409, "not_ready", "The video is not ready yet");
    return await sendVideo(req, res, job.outputMediaId, `attachment; filename="${outputFileName(job).replace(/"/g, "")}"`, (status) =>
      apiError(res, status, status === 416 ? "invalid_request" : "not_found", "This part of the video does not exist"));
  } catch (err) {
    return forwardApiError(err, res, "Could not send the video");
  }
};

/** DELETE /v1/videos/:id. Stops it when it is still running. */
export const deleteVideo = async (req: Request, res: Response) => {
  try {
    const job = await loadVideo(req, res);
    if (!job) return;
    await jobService.deleteJob(job.id);
    return res.status(204).end();
  } catch (err) {
    return forwardApiError(err, res, "Could not delete the video");
  }
};

/** GET /v1/usage: only in the cloud, the local engine has no limits */
export const getApiUsage = async (req: Request, res: Response) => {
  try {
    const { plan, limits, api } = await jobService.usage((res.locals.identity as Identity).owner, clientKey(req));
    return res.status(200).json({
      plan,
      seconds_per_day: api.dailySeconds,
      seconds_used: api.usedSeconds,
      seconds_remaining: api.remainingSeconds,
      max_video_seconds: limits.maxClipSeconds,
      max_factor: limits.maxFactor,
      max_running: limits.maxActive,
    });
  } catch (err) {
    return forwardApiError(err, res, "Could not load your usage");
  }
};

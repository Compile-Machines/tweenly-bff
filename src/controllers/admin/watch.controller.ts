import type { NextFunction, Request, Response } from "express";
import { jobService } from "../../clients/jobService.client.js";
import { mediaService } from "../../clients/mediaService.client.js";
import { adminEnabled } from "../../services/admin/adminAccount.js";
import { forwardServiceError } from "../../utils/forwardServiceError.js";
import { sendVideo } from "../../utils/sendVideo.js";
import { toJobView } from "../../utils/toJobView.js";
import { isWatchToken, signWatchToken } from "../../utils/token.js";

/**
 * GET /api/admin/videos/:job_id: one video of anybody, with links to the original and the result. Unlike for its owner,
 * the original is also there while the video is running or after it failed. A file that is gone has no link.
 */
export const getVideo = async (_req: Request, res: Response) => {
  const jobId: number = res.locals.jobId;
  try {
    const job = await jobService.getJob(jobId);
    const [before, after] = await Promise.all([
      !job.sourceRemoved && mediaService.exists(job.sourceMediaId),
      job.status === "COMPLETED" && job.outputMediaId != null && !job.outputRemoved && mediaService.exists(job.outputMediaId),
    ]);
    const view = toJobView(job);
    const link = (file: "before" | "after") => `/api/admin/videos/${jobId}/${file}?link=${signWatchToken(jobId)}`;
    res.setHeader("cache-control", "no-store");
    return res.status(200).json({
      job: {
        ...view,
        source: { ...view.source, url: before ? link("before") : null },
        output: { ...view.output, downloadUrl: after ? link("after") : null },
      },
    });
  } catch (err) {
    return forwardServiceError(err, res, "Could not load the video");
  }
};

/** A <video> can't send the admin's login, so it brings a link from getVideo: for this one video, for an hour. */
export const requireWatchLink = (req: Request, res: Response, next: NextFunction) => {
  const { link } = req.query;
  if (typeof link !== "string" || !adminEnabled() || !isWatchToken(link, res.locals.jobId as number)) {
    return res.status(401).json({ message: "This link doesn't work any more. Open the video again." });
  }
  next();
};

/** GET /api/admin/videos/:job_id/before and /after */
export const watchVideo = (file: "before" | "after") => async (req: Request, res: Response) => {
  try {
    const job = await jobService.getJob(res.locals.jobId as number);
    const mediaId = file === "before" ? job.sourceMediaId : job.outputMediaId;
    if (mediaId == null) return res.status(404).json({ message: "The video file is missing" });
    return await sendVideo(req, res, mediaId, "inline");
  } catch (err) {
    return forwardServiceError(err, res, "Could not load the video");
  }
};

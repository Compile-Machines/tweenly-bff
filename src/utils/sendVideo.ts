import type { Request, Response } from "express";
import { mediaService } from "../clients/mediaService.client.js";

const PASSTHROUGH_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges", "last-modified", "etag"];

/** Sends a video file on, or the part of it the player asks for. When it is in Cloudflare R2, the browser gets it there. */
export const sendVideo = async (req: Request, res: Response, mediaId: number, disposition: string, missing = (status: number) => res.status(status).json({ message: "The video file is missing" })) => {
  const upstream = await mediaService.streamContent(mediaId, disposition, req.headers.range);
  if (upstream.status >= 300 && upstream.status < 400 && upstream.headers.location) {
    upstream.data.resume();
    res.setHeader("cache-control", "no-store"); // the link stops working after some hours
    return res.redirect(302, String(upstream.headers.location));
  }
  if (upstream.status >= 400) {
    upstream.data.resume();
    return missing(upstream.status === 416 ? 416 : 404);
  }

  res.status(upstream.status);
  for (const header of PASSTHROUGH_HEADERS) {
    const value = upstream.headers[header];
    if (value != null) res.setHeader(header, String(value));
  }
  res.setHeader("content-disposition", disposition);

  req.on("close", () => upstream.data.destroy()); // viewer closed the tab or seeked: stop reading the file
  upstream.data.pipe(res);
};

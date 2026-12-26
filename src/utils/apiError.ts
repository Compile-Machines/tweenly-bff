import { isAxiosError } from "axios";
import type { Response } from "express";

/** Every /v1 error looks like this, and the local engine answers the same way. */
export const apiError = (res: Response, status: number, code: string, message: string) =>
  res.status(status).json({ error: { code, message } });

const CODES: Record<number, string> = { 400: "invalid_request", 404: "not_found", 413: "too_large", 415: "invalid_video", 422: "invalid_video", 429: "quota_exceeded" };

/** A failed call to a service. Its own mistakes (5xx) are never passed on in detail. */
export const forwardApiError = (err: unknown, res: Response, fallback: string) => {
  if (isAxiosError(err) && err.response && err.response.status < 500) {
    const { status } = err.response;
    const data = err.response.data as { message?: unknown; code?: unknown } | undefined;
    return apiError(res, status, typeof data?.code === "string" ? data.code : (CODES[status] ?? "invalid_request"),
      typeof data?.message === "string" ? data.message : fallback);
  }
  console.error(`[bff] /v1 ${fallback}:`, isAxiosError(err) ? (err.code ?? err.message) : err);
  return apiError(res, 503, "unavailable", `${fallback}. Please try again in a moment.`);
};

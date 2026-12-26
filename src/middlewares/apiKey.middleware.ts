import { isAxiosError } from "axios";
import type { NextFunction, Request, Response } from "express";
import { jobService } from "../clients/jobService.client.js";
import { apiError, forwardApiError } from "../utils/apiError.js";
import { clientKey } from "../utils/clientKey.js";
import type { Identity } from "./identity.middleware.js";

const WINDOW_MS = 60_000;
export const REQUESTS_PER_MINUTE = 120;
const WRONG_KEYS_PER_MINUTE = 20;

/** Counts per minute, in memory: there is one BFF. */
const counter = (limit: number) => {
  let started = 0;
  let counts = new Map<string, number>();
  const fresh = () => {
    if (Date.now() - started < WINDOW_MS) return;
    started = Date.now();
    counts = new Map();
  };
  return {
    isOver: (key: string) => (fresh(), (counts.get(key) ?? 0) >= limit),
    add: (key: string) => (fresh(), counts.set(key, (counts.get(key) ?? 0) + 1)),
    secondsLeft: () => Math.max(1, Math.ceil((started + WINDOW_MS - Date.now()) / 1000)),
  };
};
const requests = counter(REQUESTS_PER_MINUTE);
const wrongKeys = counter(WRONG_KEYS_PER_MINUTE);

const tooMany = (res: Response, seconds: number) => {
  res.setHeader("retry-after", String(seconds));
  return apiError(res, 429, "rate_limited", `Too many requests. Try again in ${seconds} s.`);
};

/** Authorization: Bearer tw_... Gives the request the same identity as the account that made the key. */
export const requireApiKey = async (req: Request, res: Response, next: NextFunction) => {
  const key = /^Bearer\s+(tw_[A-Za-z0-9_-]{20,100})$/i.exec(req.headers.authorization ?? "")?.[1];
  if (!key) return apiError(res, 401, "invalid_key", "Send your API key as: Authorization: Bearer tw_...");
  const address = clientKey(req);
  if (wrongKeys.isOver(address)) return tooMany(res, wrongKeys.secondsLeft());
  try {
    const { keyId, user } = await jobService.authenticateApiKey(key);
    if (requests.isOver(String(user.id))) return tooMany(res, requests.secondsLeft());
    requests.add(String(user.id)); // per account: more keys don't give more requests
    res.locals.apiKeyId = keyId;
    res.locals.identity = { owner: `u:${user.id}`, user: { id: user.id, email: user.email, name: user.name }, guestId: null } satisfies Identity;
  } catch (err) {
    if (isAxiosError(err) && err.response?.status === 401) wrongKeys.add(address);
    return forwardApiError(err, res, "Could not check your API key");
  }
  next();
};

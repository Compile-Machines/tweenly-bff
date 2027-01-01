import type { NextFunction, Request, Response } from "express";

/**
 * Remembers when somebody last really used the site, so the server can sleep when nobody does (tweenly-infra).
 * Starting counts as use: whoever woke the server gets time to log in.
 */
let lastUse = Date.now();
let uploads = 0;

/** What an open tab asks for by itself, without anybody touching it. */
const AUTOMATIC = [/^\/api\/health/, /^\/api\/power/, /^\/api\/jobs\/stream/, /^\/api\/usage/, /^\/api\/site/, /^\/api\/admin\/(monitor|overview)/];

/** Only requests that worked count, so a bot trying random addresses can't keep the server awake. */
export const trackUse = (req: Request, res: Response, next: NextFunction) => {
  if (req.method !== "OPTIONS" && !AUTOMATIC.some((path) => path.test(req.path))) {
    res.on("finish", () => {
      if (res.statusCode < 400) lastUse = Date.now();
    });
  }
  next();
};

/** An upload can take longer than the server waits for somebody to do something. */
export const duringUpload = async <T>(upload: () => Promise<T>): Promise<T> => {
  uploads += 1;
  try {
    return await upload();
  } finally {
    uploads -= 1;
    lastUse = Date.now();
  }
};

export const getActivity = () => ({ uploads, idleSeconds: Math.floor((Date.now() - lastUse) / 1000) });

import type { Request, Response } from "express";
import { jobService } from "../../clients/jobService.client.js";
import type { Identity } from "../../middlewares/identity.middleware.js";
import { forwardServiceError } from "../../utils/forwardServiceError.js";

/** Keys belong to an account, so a guest has none. */
const userOf = (res: Response) => {
  const { user } = res.locals.identity as Identity;
  if (!user) res.status(403).json({ message: "Log in to use the API" });
  return user;
};

/** GET /api/keys */
export const listKeys = async (_req: Request, res: Response) => {
  const user = userOf(res);
  if (!user) return;
  try {
    return res.status(200).json({ keys: await jobService.listApiKeys(user.id) });
  } catch (err) {
    return forwardServiceError(err, res, "Could not load your keys");
  }
};

/** POST /api/keys { name }. The only answer that ever contains the whole key. */
export const createKey = async (req: Request, res: Response) => {
  const user = userOf(res);
  if (!user) return;
  const name = (req.body as { name?: unknown } | undefined)?.name;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 60) {
    return res.status(400).json({ message: "Give the key a name of at most 60 characters" });
  }
  try {
    return res.status(201).json(await jobService.createApiKey(user.id, name.trim()));
  } catch (err) {
    return forwardServiceError(err, res, "Could not create the key");
  }
};

/** DELETE /api/keys/:id. Programs that use it stop working right away. */
export const deleteKey = async (req: Request, res: Response) => {
  const user = userOf(res);
  if (!user) return;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) return res.status(400).json({ message: "Invalid id" });
  try {
    await jobService.deleteApiKey(user.id, id);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return forwardServiceError(err, res, "Could not delete the key");
  }
};

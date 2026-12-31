import { isAxiosError } from "axios";
import type { Request, Response } from "express";
import { jobService } from "../../clients/jobService.client.js";
import type { ServiceUser } from "../../clients/jobService.client.js";
import { adminEmail } from "../../services/admin/adminAccount.js";
import { limitAttempts } from "../../utils/attempts.js";
import { clientKey } from "../../utils/clientKey.js";
import { forwardServiceError } from "../../utils/forwardServiceError.js";
import { signToken } from "../../utils/token.js";
import type * as dto from "./dto/post.dto.js";

const GUEST_ID = /^[A-Za-z0-9-]{16,64}$/;

// Many people can share one address (mobile networks, offices), so an address gets more tries than one account from it
const MINUTES = 15;
const wrongForAccount = limitAttempts(10, MINUTES * 60_000);
const wrongForAddress = limitAttempts(50, MINUTES * 60_000);
const signUps = limitAttempts(20, 60 * 60_000);

const toSession = (user: ServiceUser, moved: number) => ({
  token: signToken(user),
  user: { id: user.id, email: user.email, name: user.name },
  moved,
});

/** The browser sends its guest id, so the videos it already made follow the person into the account. */
const adoptGuestJobs = async (req: Request, user: ServiceUser): Promise<number> => {
  const guest = req.headers["x-guest-id"];
  if (typeof guest !== "string" || !GUEST_ID.test(guest)) return 0;
  try {
    return await jobService.claimJobs(`g:${guest}`, `u:${user.id}`);
  } catch (err) {
    console.warn("[bff] could not move guest jobs:", err instanceof Error ? err.message : err);
    return 0;
  }
};

export const register = async (req: Request, res: Response<dto.register.response | dto.register.error>) => {
  const { email, password, name } = (req.body ?? {}) as dto.register.body;
  if (typeof email !== "string" || typeof password !== "string") {
    return res.status(400).json({ message: "Email and password are required" });
  }
  // The admin is not a user, so nobody can sign up with the admin's email
  if (email.trim().toLowerCase() === adminEmail()) {
    return res.status(409).json({ message: "An account with this email already exists" });
  }
  const address = clientKey(req);
  if (signUps.isOver(address)) return res.status(429).json({ message: "Too many sign-ups from your network. Try again in an hour." });
  signUps.add(address);
  try {
    const user = await jobService.register({ email, password, name: typeof name === "string" ? name : undefined });
    const moved = await adoptGuestJobs(req, user);
    return res.status(201).json({ message: "Account created", ...toSession(user, moved) });
  } catch (err) {
    return forwardServiceError(err, res, "Could not create the account");
  }
};

export const login = async (req: Request, res: Response<dto.login.response | dto.login.error>) => {
  const { email, password } = (req.body ?? {}) as dto.login.body;
  if (typeof email !== "string" || typeof password !== "string") {
    return res.status(400).json({ message: "Email and password are required" });
  }
  const address = clientKey(req);
  const account = `${address} ${email.trim().toLowerCase()}`;
  if (wrongForAccount.isOver(account) || wrongForAddress.isOver(address)) {
    return res.status(429).json({ message: `Too many wrong passwords. Try again in ${MINUTES} minutes.` });
  }
  // Counted before the check, so many tries at the same moment don't slip through
  wrongForAccount.add(account);
  wrongForAddress.add(address);
  try {
    const user = await jobService.login({ email, password });
    wrongForAccount.clear(account);
    wrongForAddress.undo(address);
    const moved = await adoptGuestJobs(req, user);
    return res.status(200).json({ message: "Logged in", ...toSession(user, moved) });
  } catch (err) {
    if (!isAxiosError(err) || err.response?.status !== 401) {
      wrongForAccount.undo(account); // not a wrong password
      wrongForAddress.undo(address);
    }
    return forwardServiceError(err, res, "Could not log in");
  }
};

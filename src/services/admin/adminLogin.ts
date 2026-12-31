import { createHash, timingSafeEqual } from "node:crypto";
import { limitAttempts } from "../../utils/attempts.js";
import { adminEmail, adminEnabled, isAdminPassword } from "./adminAccount.js";

const same = (a: string, b: string) =>
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

export const checkAdminLogin = (email: string, password: string) => {
  const emailOk = same(email.trim().toLowerCase(), adminEmail() ?? "");
  const passwordOk = isAdminPassword(password);
  return adminEnabled() && emailOk && passwordOk;
};

// Wrong passwords per network address
const failures = limitAttempts(5, 15 * 60_000);
export const isLockedOut = failures.isOver;
export const recordFailure = failures.add;
export const clearFailures = failures.clear;

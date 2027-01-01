import type { Request, Response } from "express";
import { jobService } from "../../clients/jobService.client.js";
import type { PlanLimits, PlanName, ServiceControls } from "../../clients/jobService.client.js";
import { billingEnabled, proPriceLabel } from "../../services/billing/proPlan.js";
import { forwardServiceError } from "../../utils/forwardServiceError.js";

/** What the public pages tell visitors about the admin's settings. Everybody can read it: only add what is not private. */
export interface SiteView {
  plans: Record<PlanName, PlanLimits & { on: boolean }>;
  api: { on: boolean; dailySeconds: number };
  signupsOn: boolean;
  /** Can somebody buy Pro right now? */
  billingOn: boolean;
  /** Like "₱499 / 30 days". */
  proPriceLabel: string;
  /** The admin's own words, only while something is switched off. */
  message: string | null;
  /** True when the oldest files are removed once the storage is full. */
  removesOldFiles: boolean;
}

export const toSiteView = (controls: ServiceControls): SiteView => {
  const { videosOn, signupsOn, paymentsOn, apiOn, apiDailySeconds, freeDailySeconds, storageLimitGb, message } = controls;
  const plan = (name: PlanName) => {
    const { enabled, limits } = controls.plans[name];
    const { dailySeconds, maxClipSeconds, maxFactor, maxActive } = limits;
    const on = videosOn && enabled && dailySeconds > 0 && (name === "pro" || freeDailySeconds > 0);
    return { on, dailySeconds, maxClipSeconds, maxFactor, maxActive };
  };
  const plans = { guest: plan("guest"), free: plan("free"), pro: plan("pro") };
  const switchedOff = !videosOn || !signupsOn || !paymentsOn || !apiOn || Object.values(controls.plans).some(({ enabled }) => !enabled);
  return {
    plans,
    // What the API uses counts for the daily limit of Pro too
    api: { on: apiOn && plans.pro.on && apiDailySeconds > 0, dailySeconds: Math.min(apiDailySeconds, plans.pro.dailySeconds) },
    signupsOn,
    billingOn: billingEnabled() && paymentsOn && videosOn && controls.plans.pro.enabled,
    proPriceLabel: proPriceLabel(),
    message: switchedOff ? message : null,
    removesOldFiles: storageLimitGb > 0,
  };
};

/** Anybody can ask, so many visitors at once must not mean many database queries. */
const KEEP_MS = 10_000;
let known: { controls: ServiceControls; until: number } | null = null;

/** GET /api/site */
export const getSite = async (_req: Request, res: Response<SiteView | { message: string }>) => {
  try {
    if (!known || known.until <= Date.now()) known = { controls: await jobService.adminControls(), until: Date.now() + KEEP_MS };
    return res.status(200).json(toSiteView(known.controls));
  } catch (err) {
    return forwardServiceError(err, res, "Could not load the site's settings");
  }
};

import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../clients/jobService.client.js", () => ({
  jobService: { adminControls: vi.fn(), adminOverview: vi.fn(), storedSettings: vi.fn().mockResolvedValue({}) },
}));
vi.mock("../../clients/mediaService.client.js", () => ({ mediaService: { health: vi.fn() } }));
vi.mock("../../services/billing/proPlan.js", async (original) => ({ ...(await original<object>()), billingEnabled: () => true }));

const { ENV } = await import("../../config/env.js");
const { jobService } = await import("../../clients/jobService.client.js");
const { createApp } = await import("../../app.js");
const { serviceUsage } = await import("../helper/fixtures.js");

const app = createApp();
const limits = serviceUsage().plans;
const controls = (changes: object = {}) => ({
  videosOn: true,
  signupsOn: true,
  paymentsOn: true,
  message: "Back on Monday",
  plans: { guest: { enabled: true, limits: limits.guest }, free: { enabled: true, limits: limits.free }, pro: { enabled: true, limits: limits.pro } },
  apiOn: true,
  apiDailySeconds: 300,
  freeDailySeconds: 3600,
  storageLimitGb: 9,
  ...changes,
});
const site = () => request(app).get("/api/site");
const siteWith = async (changes: object) => {
  vi.mocked(jobService.adminControls).mockResolvedValue(controls(changes) as never);
  return (await site()).body;
};

let clock = Date.now();

describe("GET /api/site", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime((clock += 3_600_000)); // what the test before this one loaded is too old
    vi.mocked(jobService.adminControls).mockReset().mockResolvedValue(controls() as never);
  });
  afterEach(() => vi.useRealTimers());

  it("tells anybody the limits and the price, and nothing else", async () => {
    const { status, body } = await site();
    expect(status).toBe(200);
    expect(body).toEqual({
      plans: { guest: { on: true, ...limits.guest }, free: { on: true, ...limits.free }, pro: { on: true, ...limits.pro } },
      api: { on: true, dailySeconds: 300 },
      signupsOn: true,
      billingOn: true,
      proPriceLabel: expect.stringMatching(/^₱[\d,.]+ \/ 30 days$/),
      message: null, // nothing is off, so it isn't meant for anybody yet
      removesOldFiles: true,
    });
  });

  it("follows every switch", async () => {
    const off = (name: "guest" | "free" | "pro") => ({ plans: { ...controls().plans, [name]: { enabled: false, limits: limits[name] } } });
    const cases: [change: object, expected: object][] = [
      [{ videosOn: false }, { plans: { guest: { on: false }, free: { on: false }, pro: { on: false } }, api: { on: false }, billingOn: false, message: "Back on Monday" }],
      [{ signupsOn: false }, { signupsOn: false, message: "Back on Monday" }],
      [{ paymentsOn: false }, { billingOn: false, api: { on: true }, message: "Back on Monday" }],
      [{ apiOn: false }, { api: { on: false }, plans: { pro: { on: true } }, message: "Back on Monday" }],
      [{ apiDailySeconds: 0 }, { api: { on: false } }],
      [{ apiDailySeconds: 9000 }, { api: { dailySeconds: limits.pro.dailySeconds } }],
      [{ freeDailySeconds: 0 }, { plans: { guest: { on: false }, free: { on: false }, pro: { on: true } } }],
      [{ storageLimitGb: 0 }, { removesOldFiles: false }],
      [off("free"), { plans: { guest: { on: true }, free: { on: false } } }],
      [off("pro"), { plans: { pro: { on: false } }, api: { on: false }, billingOn: false }],
    ];
    for (const [change, expected] of cases) {
      vi.advanceTimersByTime(11_000);
      expect(await siteWith(change), JSON.stringify(change)).toMatchObject(expected);
    }
  });

  it("asks job-service once for many visitors, but not for long", async () => {
    await site();
    await site();
    expect(jobService.adminControls).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(11_000);
    expect((await siteWith({ apiOn: false })).api.on).toBe(false);
  });

  it("says so when job-service is down", async () => {
    vi.mocked(jobService.adminControls).mockRejectedValue(new Error("refused"));
    expect((await site()).status).toBeGreaterThanOrEqual(500);
  });

  it("doesn't keep the server awake", async () => {
    ENV.POWER_KEY = "power-key";
    vi.mocked(jobService.adminOverview).mockResolvedValue({ processing: 0 } as never);
    const idle = async () => (await request(app).get("/api/power/activity").set("X-Power-Key", "power-key")).body.idleSeconds;
    const before = await idle();
    vi.advanceTimersByTime(600_000);
    await site();
    expect(await idle()).toBe(before + 600);
  });
});

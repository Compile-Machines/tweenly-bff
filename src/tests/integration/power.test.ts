import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../clients/jobService.client.js", () => ({
  jobService: { adminOverview: vi.fn(), listJobs: vi.fn(), usage: vi.fn(), health: vi.fn(), getSettings: vi.fn() },
}));
vi.mock("../../clients/mediaService.client.js", () => ({ mediaService: { health: vi.fn() } }));

const { ENV } = await import("../../config/env.js");
const { jobService } = await import("../../clients/jobService.client.js");
const { createApp } = await import("../../app.js");
const { duringUpload } = await import("../../services/activity.js");
const { serviceUsage } = await import("../helper/fixtures.js");

const app = createApp();
const activity = (key = "power-key") => request(app).get("/api/power/activity").set("X-Power-Key", key);
const guest = (path: string) => request(app).get(path).set("X-Guest-Id", "test-guest-id-0001");

describe("power switch", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    ENV.POWER_KEY = "power-key";
    vi.mocked(jobService.adminOverview).mockResolvedValue({ processing: 2 } as never);
    vi.mocked(jobService.listJobs).mockResolvedValue([]);
    vi.mocked(jobService.usage).mockResolvedValue(serviceUsage());
  });
  afterEach(() => vi.useRealTimers());

  it("answers only with the right key, and doesn't exist without one", async () => {
    expect((await activity()).body).toMatchObject({ running: 2, uploads: 0 });
    expect((await activity("wrong-key")).status).toBe(401);
    expect((await request(app).get("/api/power/activity")).status).toBe(401);
    ENV.POWER_KEY = undefined;
    expect((await activity("")).status).toBe(404);
  });

  it("counts real use, not what an open tab or a bot asks for", async () => {
    expect((await guest("/api/jobs")).status).toBe(200);
    vi.advanceTimersByTime(600_000);
    await guest("/api/usage");
    await guest("/api/health");
    await guest("/api/nope");
    await guest("/api/admin/users"); // not logged in
    expect((await activity()).body.idleSeconds).toBe(600);
    await guest("/api/jobs");
    expect((await activity()).body.idleSeconds).toBe(0);
  });

  it("counts uploads until they end, also when they fail", async () => {
    let fail = (_: Error) => {};
    const upload = duringUpload(() => new Promise<void>((_, reject) => (fail = reject)));
    expect((await activity()).body.uploads).toBe(1);
    fail(new Error("connection lost"));
    await expect(upload).rejects.toThrow("connection lost");
    expect((await activity()).body.uploads).toBe(0);
  });

  it("doesn't guess when job-service is down", async () => {
    vi.mocked(jobService.adminOverview).mockRejectedValue(new Error("refused"));
    expect((await activity()).status).toBe(503);
  });
});

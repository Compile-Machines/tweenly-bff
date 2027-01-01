import { Readable } from "node:stream";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

process.env.ADMIN_EMAIL = "owner@tweenly.co";
process.env.ADMIN_PASSWORD = "a-long-admin-password";

vi.mock("../../clients/jobService.client.js", () => ({ jobService: { getJob: vi.fn(), storedSettings: vi.fn() } }));
vi.mock("../../clients/mediaService.client.js", () => ({ mediaService: { exists: vi.fn(), streamContent: vi.fn() } }));

const { jobService } = await import("../../clients/jobService.client.js");
const { mediaService } = await import("../../clients/mediaService.client.js");
const { createApp } = await import("../../app.js");
const { forgetSettings } = await import("../../services/admin/siteSettings.js");
const { ENV } = await import("../../config/env.js");
const { isAdminToken, signAdminToken, signToken, signWatchToken } = await import("../../utils/token.js");

const app = createApp();
const ADMIN = `Bearer ${signAdminToken()}`;
const USER = signToken({ id: 4, email: "ana@example.com", name: null });
const job = (extra: object = {}) => ({ id: 7, status: "COMPLETED", mode: "flow", factor: 2, sourceMediaId: 3, outputMediaId: 9, fileName: "a.mp4", ownerId: "u:4", ...extra }) as never;
const open = () => request(app).get("/api/admin/videos/7").set("Authorization", ADMIN);

beforeEach(() => {
  vi.resetAllMocks();
  forgetSettings();
  vi.mocked(jobService.storedSettings).mockResolvedValue({});
  vi.mocked(jobService.getJob).mockResolvedValue(job());
  vi.mocked(mediaService.exists).mockResolvedValue(true);
  vi.mocked(mediaService.streamContent).mockImplementation(
    async () => ({ status: 206, headers: { "content-type": "video/mp4", "content-range": "bytes 0-2/10" }, data: Readable.from([Buffer.from("abc")]) }) as never,
  );
});
afterEach(() => vi.useRealTimers());

describe("the admin watches a video", () => {
  it("gets both files of somebody else's video, with seeking", async () => {
    const res = await open();
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect((await request(app).get(res.body.job.source.url).set("Range", "bytes=0-2")).status).toBe(206);
    expect(mediaService.streamContent).toHaveBeenLastCalledWith(3, "inline", "bytes=0-2");
    expect((await request(app).get(res.body.job.output.downloadUrl)).status).toBe(206);
    expect(mediaService.streamContent).toHaveBeenLastCalledWith(9, "inline", undefined);
  });

  it("gets only the original of a video that failed or is running", async () => {
    for (const status of ["FAILED", "PROCESSING"]) {
      vi.mocked(jobService.getJob).mockResolvedValue(job({ status, outputMediaId: null }));
      const { source, output } = (await open()).body.job;
      expect(source.url).toMatch(/\/before\?link=/);
      expect(output.downloadUrl).toBeNull();
    }
  });

  it("gets no link to a file that is gone", async () => {
    vi.mocked(mediaService.exists).mockResolvedValue(false);
    expect((await open()).body.job).toMatchObject({ source: { url: null }, output: { downloadUrl: null } });
    vi.mocked(mediaService.exists).mockResolvedValue(true);
    vi.mocked(jobService.getJob).mockResolvedValue(job({ sourceRemoved: true, outputRemoved: true }));
    expect((await open()).body.job).toMatchObject({ source: { url: null }, output: { downloadUrl: null, removed: true } });
  });
});

describe("nobody else does", () => {
  const refused = async (url: string, authorization?: string) => {
    const call = request(app).get(url).set("X-Guest-Id", "guest-id-0123456789");
    expect((await (authorization ? call.set("Authorization", authorization) : call)).status).toBe(401);
    expect(mediaService.streamContent).not.toHaveBeenCalled();
  };

  it("refuses guests and users, also the owner", async () => {
    await refused("/api/admin/videos/7");
    await refused("/api/admin/videos/7", `Bearer ${USER}`);
    for (const file of ["before", "after"]) {
      await refused(`/api/admin/videos/7/${file}`);
      await refused(`/api/admin/videos/7/${file}`, `Bearer ${USER}`);
      await refused(`/api/admin/videos/7/${file}?link=${USER}`);
    }
  });

  it("refuses a link for another video, a changed one, and the admin's login as a link", async () => {
    await refused(`/api/admin/videos/8/after?link=${signWatchToken(7)}`);
    await refused(`/api/admin/videos/7/after?link=${signWatchToken(7).slice(0, -3)}abc`);
    await refused(`/api/admin/videos/7/after?link=${signAdminToken()}`);
    await refused(`/api/admin/videos/7/after?link=a&link=b`);
  });

  it("refuses a link after an hour, or after the admin password changed", async () => {
    const link = signWatchToken(7);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61 * 60 * 1000 });
    await refused(`/api/admin/videos/7/after?link=${link}`);
    vi.useRealTimers();
    ENV.ADMIN_PASSWORD = "another-long-password";
    await refused(`/api/admin/videos/7/after?link=${link}`);
    ENV.ADMIN_PASSWORD = "a-long-admin-password";
  });

  it("doesn't accept a link as the admin's login", async () => {
    expect(isAdminToken(signWatchToken(7))).toBe(false);
    await refused("/api/admin/videos/7", `Bearer ${signWatchToken(7)}`);
  });
});

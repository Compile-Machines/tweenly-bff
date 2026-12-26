import { Readable } from "node:stream";
import { AxiosError } from "axios";
import type { AxiosResponse } from "axios";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../clients/jobService.client.js", () => ({
  jobService: {
    authenticateApiKey: vi.fn(), usage: vi.fn(), createJob: vi.fn(), listJobs: vi.fn(), getJob: vi.fn(), deleteJob: vi.fn(),
    createApiKey: vi.fn(), listApiKeys: vi.fn(), deleteApiKey: vi.fn(), storedSettings: vi.fn(async () => ({})), health: vi.fn(),
  },
}));
vi.mock("../../clients/mediaService.client.js", () => ({
  mediaService: { uploadStream: vi.fn(), streamContent: vi.fn(), deleteMedia: vi.fn(async () => undefined), health: vi.fn() },
}));

const { jobService } = await import("../../clients/jobService.client.js");
const { mediaService } = await import("../../clients/mediaService.client.js");
const { createApp } = await import("../../app.js");
const { REQUESTS_PER_MINUTE } = await import("../../middlewares/apiKey.middleware.js");
const { signToken } = await import("../../utils/token.js");
const { serviceJob, serviceUsage } = await import("../helper/fixtures.js");

const app = createApp();
const KEY = `tw_${"a".repeat(43)}`;
let userId = 100;
const apiJob = (over = {}) => serviceJob({ ownerId: `u:${userId}`, viaApi: true, expiresAt: "2026-11-16T10:00:00Z", ...over });
const failure = (status: number, data: object) =>
  new AxiosError("x", undefined, undefined, undefined, { status, data } as AxiosResponse);
const send = (method: "get" | "post" | "delete", path: string) => request(app)[method](`/v1${path}`).set("Authorization", `Bearer ${KEY}`);
const upload = (query = "") => send("post", `/videos${query}`).attach("file", Buffer.from("video"), "a.mp4");

beforeEach(() => {
  vi.clearAllMocks();
  userId++; // a new account per test, so the request counter starts at zero
  vi.mocked(jobService.authenticateApiKey).mockResolvedValue({ keyId: 1, user: { id: userId, email: "dev@b.co", name: null } });
  vi.mocked(jobService.usage).mockResolvedValue(serviceUsage({ plan: "pro" }));
  vi.mocked(mediaService.uploadStream).mockImplementation(async (body) => {
    for await (const _ of body) void _;
    return { id: 3 } as never;
  });
});

describe("/v1 keys", () => {
  it("refuses requests without a key, and login tokens", async () => {
    const token = signToken({ id: 1, email: "a@b.co", name: null });
    for (const value of [undefined, "Bearer nope", `Bearer ${token}`]) {
      const call = request(app).get("/v1/videos");
      const res = await (value ? call.set("Authorization", value) : call);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("invalid_key");
    }
    expect(jobService.authenticateApiKey).not.toHaveBeenCalled();
  });

  it("does not accept an API key as a login", async () => {
    expect((await request(app).get("/api/keys").set("Authorization", `Bearer ${KEY}`)).status).toBe(401);
  });

  it("limits requests per account", async () => {
    vi.mocked(jobService.listJobs).mockResolvedValue([]);
    const statuses = await Promise.all(Array.from({ length: REQUESTS_PER_MINUTE + 5 }, () => send("get", "/videos").then((r) => r.status)));
    expect(statuses.filter((s) => s === 200)).toHaveLength(REQUESTS_PER_MINUTE);
    const res = await send("get", "/videos");
    expect(res.status).toBe(429);
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
  });
});

describe("/v1/videos", () => {
  it("uploads and starts a video as an API video", async () => {
    vi.mocked(jobService.createJob).mockResolvedValue(apiJob({ status: "QUEUED", progress: 0 }));
    const res = await upload("?factor=4&preprocess=denoise");
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: "7", status: "queued", factor: 4, output: null, source: { file_name: "skate.mov", fps: 29.97, duration_seconds: 10.01 }, expires_at: "2026-11-16T10:00:00Z" });
    expect(jobService.createJob).toHaveBeenCalledWith(expect.objectContaining({ ownerId: `u:${userId}`, viaApi: true, factor: 4, preprocess: "denoise" }));
  });

  it("refuses before the upload", async () => {
    const pro = serviceUsage({ plan: "pro" });
    const cases = [
      [serviceUsage({ plan: "free" }), "pro_required", 403],
      [{ ...pro, api: { ...pro.api, on: false } }, "paused", 403],
      [{ ...pro, api: { ...pro.api, remainingSeconds: 0 } }, "quota_exceeded", 429],
      [{ ...pro, activeJobs: 5 }, "too_many_running", 409],
      [{ ...pro, blocked: { code: "banned" as const, message: "No" } }, "banned", 403],
    ] as const;
    for (const [usage, code, status] of cases) {
      vi.mocked(jobService.usage).mockResolvedValue(usage);
      const res = await upload();
      expect([res.status, res.body.error.code]).toEqual([status, code]);
    }
    expect((await upload("?factor=99")).body.error.code).toBe("invalid_request");
    expect((await send("post", "/videos").send({})).status).toBe(400);
    expect(mediaService.uploadStream).not.toHaveBeenCalled();
  });

  it("removes the upload when the video can't start, and passes the reason on", async () => {
    vi.mocked(jobService.createJob).mockRejectedValue(failure(429, { message: "20 s left", code: "quota_exceeded" }));
    const res = await upload();
    expect(res.body).toEqual({ error: { code: "quota_exceeded", message: "20 s left" } });
    expect(mediaService.deleteMedia).toHaveBeenCalledWith(3);
  });

  it("hides details of a broken service", async () => {
    vi.mocked(jobService.usage).mockRejectedValue(failure(500, { message: "secret stack" }));
    const res = await upload();
    expect(res.status).toBe(503);
    expect(JSON.stringify(res.body)).not.toContain("secret");
  });

  it("only knows this account's API videos", async () => {
    for (const job of [apiJob({ ownerId: "u:1" }), apiJob({ viaApi: false })]) {
      vi.mocked(jobService.getJob).mockResolvedValue(job);
      for (const [method, path] of [["get", "/videos/7"], ["get", "/videos/7/content"], ["delete", "/videos/7"]] as const) {
        expect((await send(method, path)).body.error.code).toBe("not_found");
      }
    }
    vi.mocked(jobService.getJob).mockRejectedValue(failure(404, { message: "Job 9 not found" }));
    expect((await send("get", "/videos/9")).status).toBe(404);
    expect((await send("get", "/videos/abc")).status).toBe(404);
    expect(jobService.deleteJob).not.toHaveBeenCalled();
  });

  it("downloads when it is ready, with ranges", async () => {
    vi.mocked(jobService.getJob).mockResolvedValue(apiJob({ status: "MERGING", progress: 100 }));
    expect((await send("get", "/videos/7")).body).toMatchObject({ status: "processing", progress: 99 });
    expect((await send("get", "/videos/7/content")).body.error.code).toBe("not_ready");

    vi.mocked(jobService.getJob).mockResolvedValue(apiJob({ status: "COMPLETED", outputMediaId: 9 }));
    expect((await send("get", "/videos/7")).body.output.url).toBe("/v1/videos/7/content");
    vi.mocked(mediaService.streamContent).mockResolvedValue({ status: 206, headers: { "content-type": "video/mp4", "content-range": "bytes 0-2/10" }, data: Readable.from([Buffer.from("abc")]) } as never);
    const res = await send("get", "/videos/7/content").set("Range", "bytes=0-2");
    expect(res.status).toBe(206);
    expect(res.headers["content-disposition"]).toContain('attachment; filename="skate_4x.mp4"');
  });

  it("lists API videos, deletes, and shows usage", async () => {
    vi.mocked(jobService.listJobs).mockResolvedValue([apiJob()]);
    expect((await send("get", "/videos")).body.data).toHaveLength(1);
    expect(jobService.listJobs).toHaveBeenCalledWith(`u:${userId}`, 100, false, true);
    vi.mocked(jobService.getJob).mockResolvedValue(apiJob());
    expect((await send("delete", "/videos/7")).status).toBe(204);
    expect(jobService.deleteJob).toHaveBeenCalledWith(7);
    expect((await send("get", "/usage")).body).toMatchObject({ plan: "pro", seconds_per_day: 300, seconds_remaining: 300, max_factor: 8 });
    expect((await send("get", "/nope")).body.error.code).toBe("not_found");
  });
});

describe("/api/keys", () => {
  const login = () => `Bearer ${signToken({ id: 4, email: "a@b.co", name: null })}`;

  it("is only for accounts", async () => {
    expect((await request(app).get("/api/keys").set("X-Guest-Id", "test-guest-id-0001")).status).toBe(403);
    expect((await request(app).get("/api/keys")).status).toBe(401);
  });

  it("creates, lists and deletes the caller's own keys", async () => {
    vi.mocked(jobService.createApiKey).mockResolvedValue({ id: 1, name: "app", prefix: "tw_aaaaaa", createdAt: "", lastUsedAt: null, key: KEY });
    const made = await request(app).post("/api/keys").set("Authorization", login()).send({ name: " app ", userId: 9 });
    expect(made.status).toBe(201);
    expect(made.body.key).toBe(KEY);
    expect(jobService.createApiKey).toHaveBeenCalledWith(4, "app");
    expect((await request(app).post("/api/keys").set("Authorization", login()).send({ name: " " })).status).toBe(400);
    await request(app).delete("/api/keys/1").set("Authorization", login());
    expect(jobService.deleteApiKey).toHaveBeenCalledWith(4, 1);
  });
});

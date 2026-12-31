import { AxiosError, type AxiosResponse } from "axios";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../clients/jobService.client.js", () => ({
  jobService: { register: vi.fn(), login: vi.fn(), claimJobs: vi.fn() },
}));
vi.mock("../../clients/mediaService.client.js", () => ({ mediaService: {} }));

const { jobService } = await import("../../clients/jobService.client.js");
const { createApp } = await import("../../app.js");
const { verifyToken } = await import("../../utils/token.js");

const app = createApp();
const GUEST = "test-guest-id-0001";

beforeEach(() => vi.clearAllMocks());

describe("auth", () => {
  it("registers, returns a token and moves the guest's jobs into the account", async () => {
    vi.mocked(jobService.register).mockResolvedValue({ id: 4, email: "a@b.co", name: "Ana" });
    vi.mocked(jobService.claimJobs).mockResolvedValue(3);

    const res = await request(app).post("/api/auth/register").set("X-Guest-Id", GUEST).send({ email: "a@b.co", password: "longenough" });

    expect(res.status).toBe(201);
    expect(res.body.moved).toBe(3);
    expect(res.body.user).toEqual({ id: 4, email: "a@b.co", name: "Ana" });
    expect(verifyToken(res.body.token)?.sub).toBe(4);
    expect(jobService.claimJobs).toHaveBeenCalledWith(`g:${GUEST}`, "u:4");
  });

  it("logs in without a guest id and moves nothing", async () => {
    vi.mocked(jobService.login).mockResolvedValue({ id: 4, email: "a@b.co", name: null });
    const res = await request(app).post("/api/auth/login").send({ email: "a@b.co", password: "x" });
    expect(res.status).toBe(200);
    expect(jobService.claimJobs).not.toHaveBeenCalled();
  });

  it("rejects a body without email and password", async () => {
    expect((await request(app).post("/api/auth/login").send({})).status).toBe(400);
  });

  const wrong = () => new AxiosError("wrong", "401", undefined, undefined, { status: 401, data: { message: "Wrong email or password" } } as AxiosResponse);
  const login = (email: string, ip: string) => request(app).post("/api/auth/login").set("X-Forwarded-For", ip).send({ email, password: "guess" });

  it("stops guessing the password of one account, only from that address", async () => {
    vi.mocked(jobService.login).mockRejectedValue(wrong());
    const statuses = await Promise.all(Array.from({ length: 15 }, () => login("Ana@b.co", "203.0.113.20").then((res) => res.status)));
    expect(statuses.filter((status) => status === 401)).toHaveLength(10);
    expect(statuses.filter((status) => status === 429)).toHaveLength(5);
    expect(jobService.login).toHaveBeenCalledTimes(10);

    vi.mocked(jobService.login).mockResolvedValue({ id: 4, email: "ana@b.co", name: null });
    expect((await login("ana@b.co ", "203.0.113.20")).status).toBe(429);
    expect((await login("ana@b.co", "203.0.113.21")).status).toBe(200);
    expect((await login("ben@b.co", "203.0.113.20")).status).toBe(200);
  });

  it("stops one address that tries many accounts, even if it owns one of them", async () => {
    vi.mocked(jobService.login).mockImplementation(async ({ email }) => {
      if (email === "own@b.co") return { id: 9, email, name: null };
      throw wrong();
    });
    for (let i = 0; i < 50; i += 1) {
      expect((await login(`user${i}@b.co`, "203.0.113.22")).status).toBe(401);
      if (i % 10 === 0) expect((await login("own@b.co", "203.0.113.22")).status).toBe(200);
    }
    expect((await login("user99@b.co", "203.0.113.22")).status).toBe(429);
  });

  it("doesn't count tries while a service is down", async () => {
    vi.mocked(jobService.login).mockRejectedValue(new AxiosError("down", "ECONNREFUSED"));
    for (let i = 0; i < 12; i += 1) expect((await login("ana@b.co", "203.0.113.23")).status).toBe(503);
  });

  it("allows 20 sign-ups an hour from one address", async () => {
    vi.mocked(jobService.register).mockResolvedValue({ id: 5, email: "n@b.co", name: null });
    const signUp = () => request(app).post("/api/auth/register").set("X-Forwarded-For", "203.0.113.24").send({ email: "n@b.co", password: "longenough" });
    for (let i = 0; i < 20; i += 1) expect((await signUp()).status).toBe(201);
    expect((await signUp()).status).toBe(429);
  });
});

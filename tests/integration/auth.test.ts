import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../../src/app/app.js";
import { env } from "../../src/app/config/env.js";
import { prisma } from "../../src/app/core/lib/prisma.js";
import { LOGIN_ATTEMPTS_PER_WINDOW } from "../../src/app/modules/auth/auth.module.js";
import { seedAdmin } from "../../src/app/modules/admin/admin.service.js";

const email = "admin@apvid.test";
const password = "correct-password-123";

// The login limiter counts per client IP. With `trust proxy` set to 1, req.ip comes from
// X-Forwarded-For, so each test uses its own IP and the limit tests stay independent.
let ipCounter = 0;
const nextIp = () => `203.0.113.${++ipCounter}`;

const login = (body: object, ip = nextIp()) =>
  request(app).post("/api/v1/auth/login").set("X-Forwarded-For", ip).send(body);

const cookieHeader = (res: request.Response): string[] => {
  const header = res.headers["set-cookie"];
  return Array.isArray(header) ? header : header ? [header] : [];
};

const tokenCookie = (res: request.Response) => cookieHeader(res).find((c) => c.startsWith("apvid_token="));

let adminId: string;

beforeAll(async () => {
  await prisma.admin.deleteMany();
  await seedAdmin(prisma, { email, password });
  adminId = (await prisma.admin.findFirstOrThrow()).id;
});

afterAll(async () => {
  await prisma.admin.deleteMany();
  await prisma.$disconnect();
});

describe("POST /api/v1/auth/login", () => {
  it("sets an httpOnly apvid_token cookie and returns the admin", async () => {
    const res = await login({ email: "ADMIN@apvid.test", password });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: adminId, email });
    const cookie = tokenCookie(res);
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).toMatch(/Max-Age=\d+/);
  });

  it("returns 401 for a wrong password without setting a cookie", async () => {
    const res = await login({ email, password: "wrong-password-123" });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: "Invalid email or password" });
    expect(tokenCookie(res)).toBeUndefined();
  });

  it("returns the same 401 for an unknown email", async () => {
    const res = await login({ email: "someone@apvid.test", password });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: "Invalid email or password" });
  });

  it("returns 400 for an invalid body", async () => {
    const res = await login({ email: "not-an-email" });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Validation failed");
  });

  it(`returns 429 after ${LOGIN_ATTEMPTS_PER_WINDOW} failed attempts from one IP`, async () => {
    const ip = nextIp();
    for (let i = 0; i < LOGIN_ATTEMPTS_PER_WINDOW; i++) {
      expect((await login({ email, password: "wrong-password-123" }, ip)).status).toBe(401);
    }

    const blocked = await login({ email, password }, ip);
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toMatch(/too many login attempts/i);
    expect(tokenCookie(blocked)).toBeUndefined();

    // Other clients are not affected.
    expect((await login({ email, password })).status).toBe(200);
  }, 30_000);

  it("does not count successful logins toward the limit", async () => {
    const ip = nextIp();
    for (let i = 0; i < LOGIN_ATTEMPTS_PER_WINDOW + 1; i++) {
      expect((await login({ email, password }, ip)).status).toBe(200);
    }
  }, 30_000);
});

describe("GET /api/v1/auth/me", () => {
  it("returns the admin for a valid cookie", async () => {
    const agent = request.agent(app);
    await agent.post("/api/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ email, password }).expect(200);

    const res = await agent.get("/api/v1/auth/me");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: adminId, email });
  });

  it("returns 401 without a cookie", async () => {
    const res = await request(app).get("/api/v1/auth/me");

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: "Not logged in" });
  });

  it("returns 401 for an expired token", async () => {
    const expired = jwt.sign({ sub: adminId, email, exp: Math.floor(Date.now() / 1000) - 60 }, env.JWT_SECRET);

    const res = await request(app).get("/api/v1/auth/me").set("Cookie", `apvid_token=${expired}`);

    expect(res.status).toBe(401);
  });

  it("returns 401 for a token signed with another secret", async () => {
    const forged = jwt.sign({ sub: adminId, email }, "attacker-secret-123456", { expiresIn: "1h" });

    const res = await request(app).get("/api/v1/auth/me").set("Cookie", `apvid_token=${forged}`);

    expect(res.status).toBe(401);
  });

  it("returns 401 for a malformed token", async () => {
    const res = await request(app).get("/api/v1/auth/me").set("Cookie", "apvid_token=garbage");

    expect(res.status).toBe(401);
  });

  it("returns 401 when the admin behind a valid token no longer exists", async () => {
    const orphan = jwt.sign({ sub: "deleted-admin-id", email }, env.JWT_SECRET, { expiresIn: "1h" });

    const res = await request(app).get("/api/v1/auth/me").set("Cookie", `apvid_token=${orphan}`);

    expect(res.status).toBe(401);
  });
});

describe("POST /api/v1/auth/logout", () => {
  it("clears the cookie so /me returns 401 again", async () => {
    const agent = request.agent(app);
    await agent.post("/api/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ email, password }).expect(200);

    const res = await agent.post("/api/v1/auth/logout");

    expect(res.status).toBe(204);
    expect(tokenCookie(res)).toMatch(/apvid_token=;/);
    expect((await agent.get("/api/v1/auth/me")).status).toBe(401);
  });

  it("succeeds even when not logged in", async () => {
    expect((await request(app).post("/api/v1/auth/logout")).status).toBe(204);
  });
});

describe("/api/v1/admin/*", () => {
  it("returns 401 without the admin cookie", async () => {
    const res = await request(app).get("/api/v1/admin/boxes");

    expect(res.status).toBe(401);
  });

  it("lets a logged-in admin through to the route handlers", async () => {
    const agent = request.agent(app);
    await agent.post("/api/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ email, password }).expect(200);

    // An unknown admin route still ends in the 404 handler once the guard lets the admin through.
    expect((await agent.get("/api/v1/admin/does-not-exist")).status).toBe(404);
  });
});

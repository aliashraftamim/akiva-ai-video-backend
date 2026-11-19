import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../src/app/app.js";
import { env } from "../../src/app/config/env.js";
import { mailer } from "../../src/app/core/lib/mailer.js";
import { prisma } from "../../src/app/core/lib/prisma.js";
import { seedAdmin } from "../../src/app/modules/admin/admin.service.js";
import { FORGOT_PASSWORD_MESSAGE, INVALID_RESET_LINK_MESSAGE } from "../../src/app/modules/auth/auth.controller.js";
import {
  FORGOT_PASSWORD_REQUESTS_PER_WINDOW,
  PASSWORD_ATTEMPTS_PER_WINDOW,
} from "../../src/app/modules/auth/auth.module.js";
import { hashResetToken } from "../../src/app/modules/auth/auth.service.js";

const email = "admin@apvid.test";
const password = "original-password-123";
const newPassword = "brand-new-password-456";

// Every limiter counts per client IP (req.ip comes from X-Forwarded-For behind `trust proxy`).
let ipCounter = 0;
const nextIp = () => `198.51.100.${++ipCounter}`;

const sendMail = vi.spyOn(mailer, "send");

const forgot = (body: object, ip = nextIp()) =>
  request(app).post("/api/v1/auth/forgot-password").set("X-Forwarded-For", ip).send(body);

const reset = (body: object, ip = nextIp()) =>
  request(app).post("/api/v1/auth/reset-password").set("X-Forwarded-For", ip).send(body);

const login = (pass: string) =>
  request(app).post("/api/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ email, password: pass });

async function signedInAgent(pass = password) {
  const agent = request.agent(app);
  await agent.post("/api/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ email, password: pass }).expect(200);
  return agent;
}

/** Requests a reset link and returns the raw token from the email. */
async function requestToken(): Promise<string> {
  sendMail.mockClear();
  await forgot({ email }).expect(202);
  const text = sendMail.mock.calls[0]?.[0].text ?? "";
  const token = /token=([\w-]+)/.exec(text)?.[1];
  if (!token) throw new Error(`No reset link in email: ${text}`);
  return token;
}

beforeEach(async () => {
  sendMail.mockReset();
  sendMail.mockResolvedValue();
  await prisma.passwordResetToken.deleteMany();
  await prisma.admin.deleteMany();
  await seedAdmin(prisma, { email, password });
});

afterAll(async () => {
  sendMail.mockRestore();
  await prisma.admin.deleteMany();
  await prisma.$disconnect();
});

describe("POST /api/v1/auth/forgot-password", () => {
  it("emails a one-time link to the admin and stores only its hash", async () => {
    const res = await forgot({ email: " ADMIN@apvid.test " });

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ message: FORGOT_PASSWORD_MESSAGE });
    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0]![0];
    expect(mail.to).toBe(email);
    expect(mail.text).toContain(`${env.APP_URL}/admin/reset-password?token=`);

    const token = /token=([\w-]+)/.exec(mail.text)![1]!;
    const rows = await prisma.passwordResetToken.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).toBe(hashResetToken(token));
    expect(rows[0]!.tokenHash).not.toContain(token);
    const minutesLeft = (rows[0]!.expiresAt.getTime() - Date.now()) / 60_000;
    expect(minutesLeft).toBeGreaterThan(29);
    expect(minutesLeft).toBeLessThanOrEqual(30);
  });

  it("answers the same for an unknown email without sending anything", async () => {
    const res = await forgot({ email: "someone@apvid.test" });

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ message: FORGOT_PASSWORD_MESSAGE });
    expect(sendMail).not.toHaveBeenCalled();
    expect(await prisma.passwordResetToken.count()).toBe(0);
  });

  it("replaces an earlier link with the new one", async () => {
    const first = await requestToken();
    const second = await requestToken();

    expect(await prisma.passwordResetToken.count()).toBe(1);
    expect((await reset({ token: first, password: newPassword })).status).toBe(400);
    expect((await reset({ token: second, password: newPassword })).status).toBe(204);
  });

  it("still answers 202 when the email cannot be sent", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    sendMail.mockRejectedValue(new Error("SMTP down"));

    const res = await forgot({ email });
    await vi.waitFor(() => expect(consoleError).toHaveBeenCalled());

    expect(res.status).toBe(202);
    consoleError.mockRestore();
  });

  it("returns 400 for an invalid email", async () => {
    const res = await forgot({ email: "not-an-email" });

    expect(res.status).toBe(400);
    expect(res.body.errors.fieldErrors.email).toBeDefined();
  });

  it(`returns 429 after ${FORGOT_PASSWORD_REQUESTS_PER_WINDOW} requests from one IP`, async () => {
    const ip = nextIp();
    for (let i = 0; i < FORGOT_PASSWORD_REQUESTS_PER_WINDOW; i++) {
      expect((await forgot({ email: "someone@apvid.test" }, ip)).status).toBe(202);
    }

    const blocked = await forgot({ email }, ip);
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toMatch(/too many reset requests/i);
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/auth/reset-password", () => {
  it("sets the new password, signs out every session and uses up the link", async () => {
    const oldSession = await signedInAgent();
    const token = await requestToken();

    const res = await reset({ token, password: newPassword });

    expect(res.status).toBe(204);
    expect(res.headers["set-cookie"]?.[0]).toMatch(/^apvid_token=;/);
    expect((await login(password)).status).toBe(401);
    expect((await login(newPassword)).status).toBe(200);
    expect((await oldSession.get("/api/v1/auth/me")).status).toBe(401);
    expect(await prisma.passwordResetToken.count()).toBe(0);

    const again = await reset({ token, password: "another-password-789" });
    expect(again.status).toBe(400);
    expect(again.body).toEqual({ message: INVALID_RESET_LINK_MESSAGE });
  });

  it("rejects an expired link", async () => {
    const token = await requestToken();
    await prisma.passwordResetToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });

    const res = await reset({ token, password: newPassword });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: INVALID_RESET_LINK_MESSAGE });
    expect((await login(password)).status).toBe(200);
  });

  it("rejects an unknown token", async () => {
    const res = await reset({ token: "made-up-token", password: newPassword });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: INVALID_RESET_LINK_MESSAGE });
  });

  it("returns field errors for a weak password and keeps the link usable", async () => {
    const token = await requestToken();

    const weak = await reset({ token, password: "short" });

    expect(weak.status).toBe(400);
    expect(weak.body.errors.fieldErrors.password).toEqual(["Use at least 12 characters."]);
    expect((await reset({ token, password: newPassword })).status).toBe(204);
  });

  it(`returns 429 after ${PASSWORD_ATTEMPTS_PER_WINDOW} failed attempts from one IP`, async () => {
    const ip = nextIp();
    for (let i = 0; i < PASSWORD_ATTEMPTS_PER_WINDOW; i++) {
      expect((await reset({ token: `guess-${i}`, password: newPassword }, ip)).status).toBe(400);
    }

    const blocked = await reset({ token: await requestToken(), password: newPassword }, ip);
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toMatch(/too many password attempts/i);
  });
});

describe("POST /api/v1/auth/change-password", () => {
  const change = (agent: ReturnType<typeof request.agent>, body: object) =>
    agent.post("/api/v1/auth/change-password").set("X-Forwarded-For", nextIp()).send(body);

  it("returns 401 without a session", async () => {
    const res = await request(app)
      .post("/api/v1/auth/change-password")
      .send({ currentPassword: password, newPassword });

    expect(res.status).toBe(401);
  });

  it("changes the password and signs out every session, this one included", async () => {
    const loginRes = await login(password).expect(200);
    const oldCookie = String(loginRes.headers["set-cookie"]?.[0]).split(";")[0]!;
    const agent = request.agent(app);
    agent.jar.setCookie(oldCookie);
    const otherDevice = await signedInAgent();
    await requestToken();

    const res = await change(agent, { currentPassword: password, newPassword });

    expect(res.status).toBe(204);
    expect(res.headers["set-cookie"]?.[0]).toMatch(/^apvid_token=;/);
    expect((await agent.get("/api/v1/auth/me")).status).toBe(401);
    // Even a client that ignores the cleared cookie cannot keep using the old token.
    expect((await request(app).get("/api/v1/auth/me").set("Cookie", oldCookie)).status).toBe(401);
    expect((await otherDevice.get("/api/v1/auth/me")).status).toBe(401);
    expect((await login(password)).status).toBe(401);
    expect((await login(newPassword)).status).toBe(200);
    // An outstanding reset link no longer works.
    expect(await prisma.passwordResetToken.count()).toBe(0);
  });

  it("rejects a wrong current password", async () => {
    const agent = await signedInAgent();

    const res = await change(agent, { currentPassword: "wrong-password-000", newPassword });

    expect(res.status).toBe(400);
    expect(res.body.errors.fieldErrors).toEqual({ currentPassword: ["Current password is incorrect."] });
    expect((await agent.get("/api/v1/auth/me")).status).toBe(200);
  });

  it("rejects reusing the current password", async () => {
    const agent = await signedInAgent();

    const res = await change(agent, { currentPassword: password, newPassword: password });

    expect(res.status).toBe(400);
    expect(res.body.errors.fieldErrors.newPassword).toEqual(["Choose a password different from the current one."]);
  });

  it("returns field errors for a weak new password", async () => {
    const agent = await signedInAgent();

    const res = await change(agent, { currentPassword: password, newPassword: "short" });

    expect(res.status).toBe(400);
    expect(res.body.errors.fieldErrors.newPassword).toEqual(["Use at least 12 characters."]);
  });
});

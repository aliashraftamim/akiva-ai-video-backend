import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import { env } from "../../config/env.js";
import {
  authCookieOptions,
  hashResetToken,
  resetPasswordUrl,
  signAdminToken,
  tokenMaxAge,
  verifyAdminToken,
} from "./auth.service.js";

const admin = { id: "admin-id", email: "admin@apvid.test", sessionVersion: 3 };

describe("signAdminToken / verifyAdminToken", () => {
  it("round-trips the admin id, email and session version", () => {
    const token = signAdminToken(admin);

    expect(verifyAdminToken(token)).toEqual({ sub: admin.id, email: admin.email, ver: 3 });
  });

  it("treats a token without a session version as version 0", () => {
    const legacy = jwt.sign({ sub: admin.id, email: admin.email }, env.JWT_SECRET, { expiresIn: "1h" });

    expect(verifyAdminToken(legacy)).toEqual({ sub: admin.id, email: admin.email, ver: 0 });
  });

  it("rejects a token whose session version is not a number", () => {
    const odd = jwt.sign({ sub: admin.id, email: admin.email, ver: "1" }, env.JWT_SECRET, { expiresIn: "1h" });

    expect(verifyAdminToken(odd)).toBeNull();
  });

  it("rejects a token signed with another secret", () => {
    const forged = jwt.sign({ sub: admin.id, email: admin.email }, "some-other-secret-123", { algorithm: "HS256" });

    expect(verifyAdminToken(forged)).toBeNull();
  });

  it("rejects an expired token", () => {
    const expired = jwt.sign(
      { sub: admin.id, email: admin.email, exp: Math.floor(Date.now() / 1000) - 60 },
      env.JWT_SECRET,
    );

    expect(verifyAdminToken(expired)).toBeNull();
  });

  it("rejects an unsigned (alg: none) token", () => {
    const unsigned = jwt.sign({ sub: admin.id, email: admin.email }, "", { algorithm: "none" });

    expect(verifyAdminToken(unsigned)).toBeNull();
  });

  it("rejects garbage and tokens without the expected claims", () => {
    expect(verifyAdminToken("not-a-jwt")).toBeNull();
    expect(verifyAdminToken(jwt.sign({ email: admin.email }, env.JWT_SECRET))).toBeNull();
    expect(verifyAdminToken(jwt.sign("plain-string", env.JWT_SECRET))).toBeNull();
  });
});

describe("tokenMaxAge", () => {
  it("matches the token's remaining lifetime", () => {
    const token = jwt.sign({ sub: admin.id, exp: Math.floor(Date.now() / 1000) + 3600 }, env.JWT_SECRET);

    expect(tokenMaxAge(token)).toBeGreaterThan(3590 * 1000);
    expect(tokenMaxAge(token)).toBeLessThanOrEqual(3600 * 1000);
  });

  it("is 0 for tokens without exp or already expired", () => {
    expect(tokenMaxAge(jwt.sign({ sub: admin.id }, env.JWT_SECRET, { noTimestamp: true }))).toBe(0);
    expect(tokenMaxAge(jwt.sign({ sub: admin.id, exp: 1 }, env.JWT_SECRET))).toBe(0);
    expect(tokenMaxAge("not-a-jwt")).toBe(0);
  });
});

describe("hashResetToken", () => {
  it("is a stable SHA-256 hex digest that differs from the token", () => {
    const hash = hashResetToken("token-a");

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashResetToken("token-a")).toBe(hash);
    expect(hashResetToken("token-b")).not.toBe(hash);
  });
});

describe("resetPasswordUrl", () => {
  it("points at the frontend reset page with the token in the query", () => {
    expect(resetPasswordUrl("abc_-1")).toBe(`${env.APP_URL}/admin/reset-password?token=abc_-1`);
  });
});

describe("authCookieOptions", () => {
  it("keeps the token away from scripts and other sites", () => {
    expect(authCookieOptions()).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
  });

  it("is not secure-only outside production, so local http works", () => {
    expect(authCookieOptions().secure).toBe(false);
  });
});

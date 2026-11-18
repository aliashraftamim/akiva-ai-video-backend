import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import { env } from "../../config/env.js";
import { authCookieOptions, signAdminToken, tokenMaxAge, verifyAdminToken } from "./auth.service.js";

const admin = { id: "admin-id", email: "admin@apvid.test" };

describe("signAdminToken / verifyAdminToken", () => {
  it("round-trips the admin id and email", () => {
    const token = signAdminToken(admin);

    expect(verifyAdminToken(token)).toEqual({ sub: admin.id, email: admin.email });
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

describe("authCookieOptions", () => {
  it("keeps the token away from scripts and other sites", () => {
    expect(authCookieOptions()).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
  });

  it("is not secure-only outside production, so local http works", () => {
    expect(authCookieOptions().secure).toBe(false);
  });
});

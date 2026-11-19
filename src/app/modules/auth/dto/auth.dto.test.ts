import { describe, expect, it } from "vitest";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  newPasswordSchema,
  resetPasswordSchema,
} from "./auth.dto.js";

describe("loginSchema", () => {
  it("normalizes the email", () => {
    expect(loginSchema.parse({ email: "  Admin@APVID.test ", password: "x" })).toEqual({
      email: "admin@apvid.test",
      password: "x",
    });
  });

  it.each([
    ["missing body fields", {}],
    ["invalid email", { email: "nope", password: "secret" }],
    ["empty password", { email: "admin@apvid.test", password: "" }],
    ["oversized password", { email: "admin@apvid.test", password: "a".repeat(201) }],
    ["non-string password", { email: "admin@apvid.test", password: 123 }],
  ])("rejects %s", (_label, input) => {
    expect(loginSchema.safeParse(input).success).toBe(false);
  });
});

describe("newPasswordSchema", () => {
  it("accepts 12 characters up to 72 bytes", () => {
    expect(newPasswordSchema.safeParse("x".repeat(12)).success).toBe(true);
    expect(newPasswordSchema.safeParse("x".repeat(72)).success).toBe(true);
  });

  it("rejects passwords shorter than 12 characters", () => {
    expect(newPasswordSchema.safeParse("x".repeat(11)).error?.issues[0]?.message).toBe("Use at least 12 characters.");
  });

  it("rejects passwords longer than 72 bytes, which bcrypt would truncate", () => {
    expect(newPasswordSchema.safeParse("x".repeat(73)).success).toBe(false);
    // 37 two-byte characters = 74 bytes.
    expect(newPasswordSchema.safeParse("é".repeat(37)).error?.issues[0]?.message).toBe("Use at most 72 bytes.");
  });
});

describe("forgotPasswordSchema", () => {
  it("normalizes the email and rejects an invalid one", () => {
    expect(forgotPasswordSchema.parse({ email: " Admin@APVID.test" })).toEqual({ email: "admin@apvid.test" });
    expect(forgotPasswordSchema.safeParse({ email: "nope" }).success).toBe(false);
  });
});

describe("resetPasswordSchema", () => {
  it("needs a token and a valid new password", () => {
    expect(resetPasswordSchema.safeParse({ token: "abc", password: "long-enough-pass" }).success).toBe(true);
    expect(resetPasswordSchema.safeParse({ token: "", password: "long-enough-pass" }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ token: "abc", password: "short" }).success).toBe(false);
  });
});

describe("changePasswordSchema", () => {
  it("needs the current password and a valid new one", () => {
    expect(changePasswordSchema.safeParse({ currentPassword: "x", newPassword: "long-enough-pass" }).success).toBe(
      true,
    );
    expect(changePasswordSchema.safeParse({ currentPassword: "", newPassword: "long-enough-pass" }).success).toBe(
      false,
    );
    expect(changePasswordSchema.safeParse({ currentPassword: "x", newPassword: "short" }).success).toBe(false);
  });
});

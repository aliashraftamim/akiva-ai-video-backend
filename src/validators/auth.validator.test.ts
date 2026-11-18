import { describe, expect, it } from "vitest";
import { loginSchema } from "./auth.validator.js";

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

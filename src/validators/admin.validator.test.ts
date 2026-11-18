import { describe, expect, it } from "vitest";
import { adminSeedInputSchema } from "./admin.validator.js";

const validPassword = "correct-horse-battery";

describe("adminSeedInputSchema", () => {
  it("trims and lowercases the email", () => {
    const result = adminSeedInputSchema.parse({ email: "  Admin@APVID.com ", password: validPassword });

    expect(result).toEqual({ email: "admin@apvid.com", password: validPassword });
  });

  it("rejects a missing email or password", () => {
    const result = adminSeedInputSchema.safeParse({});

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(["email", "password"]);
  });

  it("rejects an invalid email", () => {
    expect(adminSeedInputSchema.safeParse({ email: "not-an-email", password: validPassword }).success).toBe(false);
  });

  it("rejects a password shorter than 12 characters", () => {
    expect(adminSeedInputSchema.safeParse({ email: "a@b.co", password: "short-pass1" }).success).toBe(false);
  });

  it("rejects a password longer than 72 bytes, which bcrypt would truncate", () => {
    expect(adminSeedInputSchema.safeParse({ email: "a@b.co", password: "x".repeat(73) }).success).toBe(false);
    // Multi-byte characters count by bytes, not characters.
    expect(adminSeedInputSchema.safeParse({ email: "a@b.co", password: "é".repeat(37) }).success).toBe(false);
    expect(adminSeedInputSchema.safeParse({ email: "a@b.co", password: "x".repeat(72) }).success).toBe(true);
  });
});

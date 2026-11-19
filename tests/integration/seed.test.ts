import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import bcrypt from "bcryptjs";
import { ZodError } from "zod";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/app/core/lib/prisma.js";
import { seedAdmin } from "../../src/app/modules/admin/admin.service.js";

const email = "admin@apvid.test";
const password = "first-password-123";

beforeEach(async () => {
  await prisma.admin.deleteMany();
});

afterAll(async () => {
  await prisma.admin.deleteMany();
  await prisma.$disconnect();
});

describe("seedAdmin", () => {
  it("creates the admin with a bcrypt hash, never the plain password", async () => {
    const result = await seedAdmin(prisma, { email, password });

    expect(result).toEqual({ action: "created", email });
    const admins = await prisma.admin.findMany();
    expect(admins).toHaveLength(1);
    expect(admins[0]?.passwordHash).not.toBe(password);
    expect(await bcrypt.compare(password, admins[0]!.passwordHash)).toBe(true);
  });

  it("is idempotent: a second run with the same input changes nothing", async () => {
    await seedAdmin(prisma, { email, password });
    const before = await prisma.admin.findFirstOrThrow();

    const result = await seedAdmin(prisma, { email: email.toUpperCase(), password });

    expect(result).toEqual({ action: "unchanged", email });
    expect(await prisma.admin.findMany()).toEqual([before]);
  });

  it("updates the password hash when ADMIN_PASSWORD changes", async () => {
    await seedAdmin(prisma, { email, password });
    const newPassword = "second-password-456";

    const result = await seedAdmin(prisma, { email, password: newPassword });

    expect(result.action).toBe("updated");
    const admins = await prisma.admin.findMany();
    expect(admins).toHaveLength(1);
    expect(await bcrypt.compare(newPassword, admins[0]!.passwordHash)).toBe(true);
    expect(await bcrypt.compare(password, admins[0]!.passwordHash)).toBe(false);
  });

  it("signs out sessions and voids reset links when the password changes (ADR-0010)", async () => {
    await seedAdmin(prisma, { email, password });
    const { id } = await prisma.admin.findFirstOrThrow();
    await prisma.passwordResetToken.create({
      data: { adminId: id, tokenHash: "hash", expiresAt: new Date(Date.now() + 60_000) },
    });

    await seedAdmin(prisma, { email, password: "second-password-456" });

    expect((await prisma.admin.findFirstOrThrow()).sessionVersion).toBe(1);
    expect(await prisma.passwordResetToken.count()).toBe(0);
  });

  it("keeps a single admin when ADMIN_EMAIL changes", async () => {
    await seedAdmin(prisma, { email, password });
    const { id, sessionVersion } = await prisma.admin.findFirstOrThrow();

    const result = await seedAdmin(prisma, { email: "new-admin@apvid.test", password });

    expect(result).toEqual({ action: "updated", email: "new-admin@apvid.test" });
    const admins = await prisma.admin.findMany();
    expect(admins).toHaveLength(1);
    // Same password, so existing sessions stay valid.
    expect(admins[0]).toMatchObject({ id, email: "new-admin@apvid.test", sessionVersion });
  });

  it("removes extra admin rows so only one login exists", async () => {
    await prisma.admin.createMany({
      data: [
        { email: "old-1@apvid.test", passwordHash: "x" },
        { email, passwordHash: "x" },
      ],
    });

    const result = await seedAdmin(prisma, { email, password });

    expect(result.action).toBe("updated");
    const admins = await prisma.admin.findMany();
    expect(admins.map((admin) => admin.email)).toEqual([email]);
  });

  it("rejects missing or invalid credentials without touching the database", async () => {
    await expect(seedAdmin(prisma, {})).rejects.toBeInstanceOf(ZodError);
    await expect(seedAdmin(prisma, { email: "nope", password })).rejects.toBeInstanceOf(ZodError);
    await expect(seedAdmin(prisma, { email, password: "short" })).rejects.toBeInstanceOf(ZodError);

    expect(await prisma.admin.count()).toBe(0);
  });
});

describe("db:seed script", () => {
  const tsxCli = createRequire(import.meta.url).resolve("tsx/cli");
  const runSeed = (extraEnv: Record<string, string>) =>
    execFileSync(process.execPath, [tsxCli, "src/scripts/seed.ts"], {
      env: { ...process.env, ...extraEnv },
      encoding: "utf8",
      stdio: "pipe",
    });

  it("seeds the admin from ADMIN_EMAIL / ADMIN_PASSWORD and is safe to re-run", () => {
    expect(runSeed({ ADMIN_EMAIL: email, ADMIN_PASSWORD: password })).toContain(`Admin ${email}: created`);
    expect(runSeed({ ADMIN_EMAIL: email, ADMIN_PASSWORD: password })).toContain(`Admin ${email}: unchanged`);
  }, 30_000);

  it("exits non-zero when the variables are missing", () => {
    expect(() => runSeed({ ADMIN_EMAIL: "", ADMIN_PASSWORD: "" })).toThrow(/ADMIN_EMAIL/);
  }, 30_000);
});

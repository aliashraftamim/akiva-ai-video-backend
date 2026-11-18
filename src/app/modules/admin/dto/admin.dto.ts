import { z } from "zod";

export const ADMIN_PASSWORD_MIN_LENGTH = 12;

/** Credentials the seed script reads from ADMIN_EMAIL / ADMIN_PASSWORD. */
export const adminSeedInputSchema = z.object({
  email: z
    .string({ error: "ADMIN_EMAIL is required" })
    .trim()
    .toLowerCase()
    .pipe(z.email({ error: "ADMIN_EMAIL must be a valid email address" })),
  password: z
    .string({ error: "ADMIN_PASSWORD is required" })
    .min(ADMIN_PASSWORD_MIN_LENGTH, {
      error: `ADMIN_PASSWORD must be at least ${ADMIN_PASSWORD_MIN_LENGTH} characters`,
    })
    // bcrypt ignores everything after 72 bytes, so reject longer passwords instead of silently truncating.
    .refine((value) => Buffer.byteLength(value, "utf8") <= 72, { error: "ADMIN_PASSWORD must be at most 72 bytes" }),
});

/** Raw values straight from the environment; either may be missing. */
export type AdminSeedInput = { email?: string | undefined; password?: string | undefined };

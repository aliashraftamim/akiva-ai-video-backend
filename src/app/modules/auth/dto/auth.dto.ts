import { z } from "zod";
import { ADMIN_PASSWORD_MIN_LENGTH } from "../../admin/dto/admin.dto.js";

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

// Only bounded so a huge body cannot keep bcrypt busy; new passwords use newPasswordSchema.
const existingPasswordSchema = z.string().min(1).max(200);

/** Rules for a password the admin sets: same as the seed's ADMIN_PASSWORD. */
export const newPasswordSchema = z
  .string()
  .min(ADMIN_PASSWORD_MIN_LENGTH, { error: `Use at least ${ADMIN_PASSWORD_MIN_LENGTH} characters.` })
  // bcrypt ignores everything after 72 bytes, so reject longer passwords instead of silently truncating.
  .refine((value) => Buffer.byteLength(value, "utf8") <= 72, { error: "Use at most 72 bytes." });

/** Body of POST /api/v1/auth/login. */
export const loginSchema = z.object({
  email: emailSchema,
  password: existingPasswordSchema,
});

/** Body of POST /api/v1/auth/forgot-password. */
export const forgotPasswordSchema = z.object({ email: emailSchema });

/** Body of POST /api/v1/auth/reset-password. */
export const resetPasswordSchema = z.object({
  token: z.string().min(1).max(200),
  password: newPasswordSchema,
});

/** Body of POST /api/v1/auth/change-password. */
export const changePasswordSchema = z.object({
  currentPassword: existingPasswordSchema,
  newPassword: newPasswordSchema,
});

export type LoginInput = z.infer<typeof loginSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

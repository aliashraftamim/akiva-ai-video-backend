import "dotenv/config";
import { z } from "zod";

const optionalString = z
  .string()
  .optional()
  .transform((value) => value?.trim() || undefined);

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  JWT_EXPIRES_IN: z.string().default("7d"),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  UPLOAD_DIR: z.string().default("uploads"),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(5),
  // S3 storage for uploads. With AWS_BUCKET set, banners go to S3 instead of UPLOAD_DIR.
  // Empty values (e.g. `AWS_BUCKET=`) count as unset.
  AWS_BUCKET: optionalString,
  AWS_REGION: optionalString,
  AWS_ACCESS_KEY_ID: optionalString,
  AWS_SECRET_ACCESS_KEY: optionalString,
  // Public base URL of the bucket (e.g. a CloudFront domain); defaults to the S3 endpoint.
  AWS_PUBLIC_URL: optionalString.pipe(z.url().optional()).transform((value) => value?.replace(/\/+$/, "")),
  // HMAC key for click IP hashes (ADR-0004); changing it starts a fresh 24h dedupe window.
  CLICK_IP_SALT: z.string().min(32),
  // Public frontend origin, used to build links in emails (password reset, ADR-0010).
  APP_URL: z
    .url()
    .default("http://localhost:3000")
    .transform((value) => value.replace(/\/+$/, "")),
  // Outgoing email. Without SMTP_HOST, emails are printed to the console outside production.
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  // "true" for implicit TLS (usually port 465); otherwise STARTTLS is used when offered.
  SMTP_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().default("APVID.COM <no-reply@localhost>"),
  // Only read by the seed script (`npm run db:seed`), which validates them itself.
  ADMIN_EMAIL: z.string().optional(),
  ADMIN_PASSWORD: z.string().optional(),
});

const parsed = envSchema
  .refine((value) => !value.AWS_BUCKET || value.AWS_REGION, {
    path: ["AWS_REGION"],
    message: "AWS_REGION is required when AWS_BUCKET is set",
  })
  .safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", z.flattenError(parsed.error).fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

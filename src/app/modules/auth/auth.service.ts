import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt, { type SignOptions } from "jsonwebtoken";
import type { CookieOptions } from "express";
import { env } from "../../config/env.js";
import { mailer } from "../../core/lib/mailer.js";
import { prisma } from "../../core/lib/prisma.js";
import { HttpError, validationError } from "../../core/middlewares/error-handler.js";
import { BCRYPT_ROUNDS } from "../admin/admin.service.js";

/** Name of the httpOnly cookie that carries the admin JWT (ADR-0003). */
export const AUTH_COOKIE = "apvid_token";

/** How long a password reset link works (ADR-0010). */
export const RESET_TOKEN_TTL_MINUTES = 30;

const JWT_ALGORITHM = "HS256";

export type AuthAdmin = { id: string; email: string };

/** An admin plus the session version their tokens must carry (ADR-0010). */
export type SessionAdmin = AuthAdmin & { sessionVersion: number };

type TokenPayload = { sub: string; email: string; ver: number };

const sessionSelect = { id: true, email: true, sessionVersion: true } as const;

// Compared against when the email is unknown, so a wrong email costs as long as a wrong password.
const DUMMY_HASH = bcrypt.hashSync("apvid-dummy-password", BCRYPT_ROUNDS);

/** Returns the admin when the credentials match, otherwise null. */
export async function authenticateAdmin(email: string, password: string): Promise<SessionAdmin | null> {
  const admin = await prisma.admin.findUnique({ where: { email } });
  const matches = await bcrypt.compare(password, admin?.passwordHash ?? DUMMY_HASH);
  return admin && matches ? { id: admin.id, email: admin.email, sessionVersion: admin.sessionVersion } : null;
}

/**
 * Looks up the admin a verified token belongs to. Null when that row no longer exists
 * (re-seeded admin) or the password changed after the token was issued.
 */
export async function findSessionAdmin(payload: TokenPayload): Promise<AuthAdmin | null> {
  const admin = await prisma.admin.findUnique({ where: { id: payload.sub }, select: sessionSelect });
  if (!admin || admin.sessionVersion !== payload.ver) return null;
  return { id: admin.id, email: admin.email };
}

export function signAdminToken(admin: SessionAdmin): string {
  const payload: TokenPayload = { sub: admin.id, email: admin.email, ver: admin.sessionVersion };
  return jwt.sign(payload, env.JWT_SECRET, {
    algorithm: JWT_ALGORITHM,
    expiresIn: env.JWT_EXPIRES_IN as SignOptions["expiresIn"],
  });
}

/** Returns the token's payload, or null when it is malformed, forged, or expired. */
export function verifyAdminToken(token: string): TokenPayload | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, { algorithms: [JWT_ALGORITHM] });
    if (typeof decoded === "string" || typeof decoded.sub !== "string" || typeof decoded.email !== "string") {
      return null;
    }
    // Tokens issued before session versions existed carry no `ver`; they match the initial 0.
    const ver: unknown = decoded.ver ?? 0;
    if (typeof ver !== "number") return null;
    return { sub: decoded.sub, email: decoded.email, ver };
  } catch {
    return null;
  }
}

/** Cookie settings shared by login (set) and logout (clear) so the browser matches them. */
export function authCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
  };
}

/** Milliseconds until the token expires, so the cookie never outlives the JWT inside it. */
export function tokenMaxAge(token: string): number {
  const decoded = jwt.decode(token);
  if (!decoded || typeof decoded === "string" || typeof decoded.exp !== "number") return 0;
  return Math.max(0, decoded.exp * 1000 - Date.now());
}

/** Only this hash is stored, so a database leak does not expose working reset links. */
export function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function resetPasswordUrl(token: string): string {
  return `${env.APP_URL}/admin/reset-password?token=${encodeURIComponent(token)}`;
}

/**
 * Emails a one-time reset link when `email` belongs to the admin; does nothing
 * otherwise, so callers answer the same either way. A new request replaces any
 * earlier link. The email is sent in the background so the response time does not
 * reveal whether the address matched; send failures are logged.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const now = new Date();
  await prisma.passwordResetToken.deleteMany({ where: { expiresAt: { lte: now } } });

  const admin = await prisma.admin.findUnique({ where: { email }, select: { id: true, email: true } });
  if (!admin) return;

  const token = randomBytes(32).toString("base64url");
  await prisma.$transaction([
    prisma.passwordResetToken.deleteMany({ where: { adminId: admin.id } }),
    prisma.passwordResetToken.create({
      data: {
        adminId: admin.id,
        tokenHash: hashResetToken(token),
        expiresAt: new Date(now.getTime() + RESET_TOKEN_TTL_MINUTES * 60_000),
      },
    }),
  ]);

  mailer
    .send({
      to: admin.email,
      subject: "Reset your APVID.COM admin password",
      text: [
        "Someone asked to reset the password for the APVID.COM admin account.",
        "",
        `Open this link within ${RESET_TOKEN_TTL_MINUTES} minutes to choose a new password:`,
        resetPasswordUrl(token),
        "",
        "The link works once. If you did not ask for this, ignore this email; your password stays the same.",
      ].join("\n"),
    })
    .catch((error: unknown) => console.error("Password reset email failed:", error));
}

/**
 * Sets a new password from a reset link. Returns false when the token is unknown,
 * expired, or already used. Success signs out every existing session and removes
 * all outstanding reset links.
 */
export async function resetAdminPassword(token: string, password: string): Promise<boolean> {
  const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashResetToken(token) } });
  if (!record || record.expiresAt <= new Date()) return false;

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  return prisma.$transaction(async (tx) => {
    // Deleting the row claims it, so two concurrent requests cannot both use one link.
    const { count } = await tx.passwordResetToken.deleteMany({
      where: { id: record.id, expiresAt: { gt: new Date() } },
    });
    if (count === 0) return false;

    await tx.admin.update({
      where: { id: record.adminId },
      data: { passwordHash, sessionVersion: { increment: 1 }, resetTokens: { deleteMany: {} } },
    });
    return true;
  });
}

/**
 * Changes the signed-in admin's password after checking the current one. Signs out
 * every session, including the one making the request.
 */
export async function changeAdminPassword(
  adminId: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const admin = await prisma.admin.findUnique({ where: { id: adminId } });
  if (!admin) throw new HttpError(401, "Session is invalid or has expired");

  if (!(await bcrypt.compare(currentPassword, admin.passwordHash))) {
    throw validationError({ currentPassword: ["Current password is incorrect."] });
  }
  if (currentPassword === newPassword) {
    throw validationError({ newPassword: ["Choose a password different from the current one."] });
  }

  await prisma.admin.update({
    where: { id: adminId },
    data: {
      passwordHash: await bcrypt.hash(newPassword, BCRYPT_ROUNDS),
      sessionVersion: { increment: 1 },
      resetTokens: { deleteMany: {} },
    },
  });
}

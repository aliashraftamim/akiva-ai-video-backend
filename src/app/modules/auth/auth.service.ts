import bcrypt from "bcryptjs";
import jwt, { type SignOptions } from "jsonwebtoken";
import type { CookieOptions } from "express";
import { env } from "../../config/env.js";
import { prisma } from "../../core/lib/prisma.js";
import { BCRYPT_ROUNDS } from "../admin/admin.service.js";

/** Name of the httpOnly cookie that carries the admin JWT (ADR-0003). */
export const AUTH_COOKIE = "apvid_token";

const JWT_ALGORITHM = "HS256";

export type AuthAdmin = { id: string; email: string };

type TokenPayload = { sub: string; email: string };

// Compared against when the email is unknown, so a wrong email costs as long as a wrong password.
const DUMMY_HASH = bcrypt.hashSync("apvid-dummy-password", BCRYPT_ROUNDS);

/** Returns the admin when the credentials match, otherwise null. */
export async function authenticateAdmin(email: string, password: string): Promise<AuthAdmin | null> {
  const admin = await prisma.admin.findUnique({ where: { email } });
  const matches = await bcrypt.compare(password, admin?.passwordHash ?? DUMMY_HASH);
  return admin && matches ? { id: admin.id, email: admin.email } : null;
}

/** Looks up the admin a verified token belongs to; null if that row no longer exists. */
export async function findAdminById(id: string): Promise<AuthAdmin | null> {
  return prisma.admin.findUnique({ where: { id }, select: { id: true, email: true } });
}

export function signAdminToken(admin: AuthAdmin): string {
  const payload: TokenPayload = { sub: admin.id, email: admin.email };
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
    return { sub: decoded.sub, email: decoded.email };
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

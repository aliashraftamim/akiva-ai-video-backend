import { randomBytes } from "node:crypto";
import { Prisma } from "../../../generated/prisma/client.js";

/**
 * URL-safe slug: accents stripped, lowercase, runs of anything else become one hyphen.
 * Returns `fallback` when nothing Latin is left (e.g. a title in another script).
 */
export const slugify = (text: string, fallback: string, maxLength = 60) =>
  text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/, "") || fallback;

/** `base` on the first attempt, then `base-<6 hex chars>`. */
export const slugCandidate = (base: string, attempt: number) =>
  attempt === 0 ? base : `${base}-${randomBytes(3).toString("hex")}`;

export const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/**
 * Runs `create` with `base` as the slug, retrying with a random suffix while the slug is
 * taken. Relies on the unique index, so two concurrent inserts cannot get the same slug.
 */
export async function createWithUniqueSlug<T>(
  base: string,
  create: (slug: string) => Promise<T>,
  maxAttempts = 5,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await create(slugCandidate(base, attempt));
    } catch (error) {
      if (!isUniqueViolation(error) || attempt >= maxAttempts - 1) throw error;
    }
  }
}

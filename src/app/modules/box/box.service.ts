import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { Prisma, type BoxStatus } from "../../../generated/prisma/client.js";
import { prisma } from "../../core/lib/prisma.js";
import { createWithUniqueSlug, slugify } from "../../core/lib/slug.js";
import { deleteFile, localFilePath, publicUrl, putFile, usesS3 } from "../../core/lib/storage.js";
import { HttpError, validationError } from "../../core/middlewares/error-handler.js";
import type { ListAdminBoxesQuery, ListBoxesQuery, UpdateBoxInput } from "./dto/box.dto.js";

/** Every stored banner is a WebP of exactly this size (16:9); see design-system.md. */
export const BANNER_WIDTH = 1280;
export const BANNER_HEIGHT = 720;
export const BANNER_DIR = "banners";
const ACCEPTED_FORMATS = new Set(["jpeg", "png", "webp"]);

export interface PublicBox {
  id: string;
  name: string;
  slug: string;
  /** Owner-written, plain text; null when not given. */
  tagline: string | null;
  description: string | null;
  /** Preset card colour name (BOX_ACCENT_COLORS); null = default style. */
  accentColor: string | null;
  /** Up to 3 short selling points (plain text). */
  highlights: string[];
  /** Button label; null = the frontend's default. */
  ctaLabel: string | null;
  bannerUrl: string;
  clickCount: number;
}

/** URL of a stored banner: the S3 object URL, or `/uploads/...` when stored on disk. */
export const bannerUrl = (bannerPath: string) => publicUrl(bannerPath);

/** Columns behind a PublicBox; shared with the dashboard's top boxes. */
export const publicBoxSelect = {
  id: true,
  name: true,
  slug: true,
  tagline: true,
  description: true,
  accentColor: true,
  highlights: true,
  ctaLabel: true,
  bannerPath: true,
  clickCount: true,
} satisfies Prisma.BoxSelect;

export const toPublicBox = (box: Prisma.BoxGetPayload<{ select: typeof publicBoxSelect }>): PublicBox => ({
  id: box.id,
  name: box.name,
  slug: box.slug,
  tagline: box.tagline,
  description: box.description,
  accentColor: box.accentColor,
  highlights: box.highlights,
  ctaLabel: box.ctaLabel,
  bannerUrl: bannerUrl(box.bannerPath),
  clickCount: box.clickCount,
});

/**
 * Prisma passes `contains` straight into ILIKE without escaping, so `%` or `_` in a search
 * would act as wildcards. Escape them (and the backslash escape char) to match literally.
 */
export const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

/** Approved boxes ranked by clicks, then newest; `id` keeps pagination stable on ties. */
export async function listPublicBoxes({ page, pageSize, q }: ListBoxesQuery) {
  const where: Prisma.BoxWhereInput = {
    status: "APPROVED",
    ...(q ? { name: { contains: escapeLike(q), mode: "insensitive" } } : {}),
  };

  const [rows, total] = await prisma.$transaction([
    prisma.box.findMany({
      where,
      orderBy: [{ clickCount: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: publicBoxSelect,
    }),
    prisma.box.count({ where }),
  ]);

  return { page, pageSize, total, items: rows.map(toPublicBox) };
}

/** URL-safe slug from a box name; falls back to "box" when nothing Latin is left. */
export const toSlug = (name: string) => slugify(name, "box");

/**
 * Checks that the upload really is a JPEG/PNG/WebP (the declared MIME type can lie) and
 * converts it to a WebP of BANNER_WIDTH x BANNER_HEIGHT, cropped to fill.
 */
export async function processBanner(input: Buffer): Promise<Buffer> {
  const invalid = () => validationError({ banner: ["The file is not a valid JPEG, PNG or WebP image."] });

  let format: string | undefined;
  try {
    ({ format } = await sharp(input).metadata());
  } catch {
    throw invalid();
  }
  if (!format || !ACCEPTED_FORMATS.has(format)) throw invalid();

  try {
    return await sharp(input)
      .rotate() // apply EXIF orientation before cropping
      .resize(BANNER_WIDTH, BANNER_HEIGHT, { fit: "cover", position: "attention" })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    throw invalid();
  }
}

/** Prisma's "record to update/delete does not exist". */
const isNotFound = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";

export interface AdminBox extends PublicBox {
  websiteUrl: string;
  status: BoxStatus;
  createdAt: Date;
}

const adminBoxSelect = {
  ...publicBoxSelect,
  websiteUrl: true,
  status: true,
  createdAt: true,
} satisfies Prisma.BoxSelect;

type AdminBoxRow = Prisma.BoxGetPayload<{ select: typeof adminBoxSelect }>;

export const toAdminBox = (box: AdminBoxRow): AdminBox => ({
  ...toPublicBox(box),
  websiteUrl: box.websiteUrl,
  status: box.status,
  createdAt: box.createdAt,
});

const boxNotFound = () => new HttpError(404, "Box not found");

/**
 * Every box (or one status) for moderation, newest first; `id` keeps pagination stable.
 * `q` matches the name or the link. `counts` has the boxes per status for the same search,
 * ignoring the status filter, so the admin's status tabs can show their sizes.
 */
export async function listAdminBoxes({ status, q, page, pageSize }: ListAdminBoxesQuery) {
  const search: Prisma.BoxWhereInput = q
    ? {
        OR: [
          { name: { contains: escapeLike(q), mode: "insensitive" } },
          { websiteUrl: { contains: escapeLike(q), mode: "insensitive" } },
        ],
      }
    : {};
  const where: Prisma.BoxWhereInput = status ? { ...search, status } : search;

  const [rows, total, groups] = await prisma.$transaction([
    prisma.box.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: adminBoxSelect,
    }),
    prisma.box.count({ where }),
    prisma.box.groupBy({ by: ["status"], where: search, orderBy: { status: "asc" }, _count: { _all: true } }),
  ]);

  const counts: Record<BoxStatus, number> = { PENDING: 0, APPROVED: 0, REJECTED: 0 };
  for (const group of groups) {
    const count = group._count;
    counts[group.status] = typeof count === "object" && count ? (count._all ?? 0) : 0;
  }

  return { page, pageSize, total, counts, items: rows.map(toAdminBox) };
}

/** Approve, reject or edit a box. The slug stays as it was, so renaming never breaks links. */
export async function updateBox(id: string, data: UpdateBoxInput): Promise<AdminBox> {
  try {
    return toAdminBox(await prisma.box.update({ where: { id }, data, select: adminBoxSelect }));
  } catch (error) {
    throw isNotFound(error) ? boxNotFound() : error;
  }
}

/**
 * Absolute path of a banner stored on disk, or null when `bannerPath` would point outside
 * UPLOAD_DIR (never delete files there, whatever the database says).
 */
export const bannerFilePath = localFilePath;

/**
 * Deletes a box (its clicks cascade) and then its banner (on S3 or disk). The file stays
 * if another box still uses the same path; a missing file is not an error.
 */
export async function deleteBox(id: string): Promise<void> {
  let bannerPath: string;
  try {
    ({ bannerPath } = await prisma.box.delete({ where: { id }, select: { bannerPath: true } }));
  } catch (error) {
    throw isNotFound(error) ? boxNotFound() : error;
  }

  if (!usesS3() && !bannerFilePath(bannerPath)) return;
  if ((await prisma.box.count({ where: { bannerPath } })) > 0) return;
  try {
    await deleteFile(bannerPath);
  } catch (error) {
    // The row is already gone; an orphaned file is harmless, so do not fail the request.
    console.error(`Could not remove banner ${bannerPath}`, error);
  }
}

/**
 * Saves a contributor's box as PENDING with its banner under `banners/` (S3 or UPLOAD_DIR).
 * A taken slug gets a random suffix; the banner file is removed if the insert fails.
 */
export async function createSubmission(input: {
  name: string;
  websiteUrl: string;
  tagline?: string | null;
  description?: string | null;
  accentColor?: string | null;
  highlights?: string[];
  ctaLabel?: string | null;
  banner: Buffer;
}) {
  const webp = await processBanner(input.banner);

  const bannerPath = `${BANNER_DIR}/${randomUUID()}.webp`;
  await putFile(bannerPath, webp, "image/webp");

  try {
    return await createWithUniqueSlug(toSlug(input.name), (slug) =>
      prisma.box.create({
        data: {
          name: input.name,
          slug,
          websiteUrl: input.websiteUrl,
          tagline: input.tagline ?? null,
          description: input.description ?? null,
          accentColor: input.accentColor ?? null,
          highlights: input.highlights ?? [],
          ctaLabel: input.ctaLabel ?? null,
          bannerPath,
          status: "PENDING",
        },
        select: { id: true, slug: true, status: true },
      }),
    );
  } catch (error) {
    await deleteFile(bannerPath).catch((cleanupError: unknown) =>
      console.error(`Could not remove banner ${bannerPath}`, cleanupError),
    );
    throw error;
  }
}

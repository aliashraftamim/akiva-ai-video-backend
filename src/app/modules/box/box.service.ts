import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { Prisma } from "../../../generated/prisma/client.js";
import { env } from "../../config/env.js";
import { prisma } from "../../core/lib/prisma.js";
import { validationError } from "../../core/middlewares/error-handler.js";
import type { ListBoxesQuery } from "./dto/box.dto.js";

/** Every stored banner is a WebP of exactly this size (16:9); see design-system.md. */
export const BANNER_WIDTH = 1280;
export const BANNER_HEIGHT = 720;
export const BANNER_DIR = "banners";
const ACCEPTED_FORMATS = new Set(["jpeg", "png", "webp"]);

export interface PublicBox {
  id: string;
  name: string;
  slug: string;
  bannerUrl: string;
  clickCount: number;
}

/** Root-relative URL of a banner served by the static `/uploads` route. */
export const bannerUrl = (bannerPath: string) => `/uploads/${bannerPath.replace(/\\/g, "/").replace(/^\/+/, "")}`;

export const toPublicBox = (box: {
  id: string;
  name: string;
  slug: string;
  bannerPath: string;
  clickCount: number;
}): PublicBox => ({
  id: box.id,
  name: box.name,
  slug: box.slug,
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
      select: { id: true, name: true, slug: true, bannerPath: true, clickCount: true },
    }),
    prisma.box.count({ where }),
  ]);

  return { page, pageSize, total, items: rows.map(toPublicBox) };
}

/** URL-safe slug from a box name; falls back to "box" when nothing Latin is left. */
export const toSlug = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "") || "box";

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

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/**
 * Saves a contributor's box as PENDING with its banner in `<UPLOAD_DIR>/banners/`.
 * A taken slug gets a random suffix; the banner file is removed if the insert fails.
 */
export async function createSubmission(input: { name: string; websiteUrl: string; banner: Buffer }) {
  const webp = await processBanner(input.banner);

  const bannerPath = `${BANNER_DIR}/${randomUUID()}.webp`;
  const filePath = path.join(env.UPLOAD_DIR, bannerPath);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, webp);

  const base = toSlug(input.name);
  try {
    for (let attempt = 0; ; attempt++) {
      const slug = attempt === 0 ? base : `${base}-${randomBytes(3).toString("hex")}`;
      try {
        return await prisma.box.create({
          data: { name: input.name, slug, websiteUrl: input.websiteUrl, bannerPath, status: "PENDING" },
          select: { id: true, slug: true, status: true },
        });
      } catch (error) {
        if (!isUniqueViolation(error) || attempt >= 4) throw error;
      }
    }
  } catch (error) {
    await rm(filePath, { force: true });
    throw error;
  }
}

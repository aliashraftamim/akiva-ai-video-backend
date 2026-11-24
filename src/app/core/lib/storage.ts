import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DeleteObjectCommand, DeleteObjectsCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { env } from "../../config/env.js";

/**
 * File storage for uploads (box banners). With AWS_BUCKET set, files go to S3 and are
 * served from the bucket (or AWS_PUBLIC_URL, e.g. CloudFront); otherwise they are written
 * under UPLOAD_DIR and served by the API's static `/uploads` route.
 *
 * A key is a relative, forward-slash path such as `banners/<uuid>.webp`; it is what the
 * database stores in `Box.bannerPath`.
 */

const s3 = env.AWS_BUCKET
  ? new S3Client({
      region: env.AWS_REGION,
      // Without explicit keys the SDK falls back to its default chain (instance role etc.).
      ...(env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY
        ? { credentials: { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY } }
        : {}),
    })
  : null;

export const usesS3 = () => s3 !== null;

/** Normalises a stored key: forward slashes, no leading slash. */
export const normalizeKey = (key: string) => key.replace(/\\/g, "/").replace(/^\/+/, "");

const s3BaseUrl = () => env.AWS_PUBLIC_URL ?? `https://${env.AWS_BUCKET}.s3.${env.AWS_REGION}.amazonaws.com`;

/** URL a browser can load the file from: absolute for S3, root-relative (`/uploads/...`) on disk. */
export function publicUrl(key: string): string {
  const clean = normalizeKey(key);
  return s3 ? `${s3BaseUrl()}/${clean.split("/").map(encodeURIComponent).join("/")}` : `/uploads/${clean}`;
}

/**
 * Absolute path of a stored file on disk, or null when `key` would point outside
 * UPLOAD_DIR (never touch files there, whatever the database says).
 */
export function localFilePath(key: string): string | null {
  const root = path.resolve(env.UPLOAD_DIR);
  const file = path.resolve(root, key);
  return file.startsWith(root + path.sep) ? file : null;
}

const CACHE_CONTROL = "public, max-age=2592000, immutable"; // 30 days, like the static route

export async function putFile(key: string, body: Buffer, contentType: string): Promise<void> {
  const clean = normalizeKey(key);
  if (s3) {
    await s3.send(
      new PutObjectCommand({
        Bucket: env.AWS_BUCKET,
        Key: clean,
        Body: body,
        ContentType: contentType,
        CacheControl: CACHE_CONTROL,
      }),
    );
    return;
  }
  const file = localFilePath(clean);
  if (!file) throw new Error(`Refusing to write outside UPLOAD_DIR: ${key}`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, body);
}

/** Removes a file; a missing file is not an error. */
export async function deleteFile(key: string): Promise<void> {
  const clean = normalizeKey(key);
  if (s3) {
    await s3.send(new DeleteObjectCommand({ Bucket: env.AWS_BUCKET, Key: clean }));
    return;
  }
  const file = localFilePath(clean);
  if (file) await rm(file, { force: true });
}

/** Removes several files (used by the seed reset scripts). */
export async function deleteFiles(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  if (s3) {
    // DeleteObjects takes at most 1000 keys per call.
    for (let i = 0; i < keys.length; i += 1000) {
      await s3.send(
        new DeleteObjectsCommand({
          Bucket: env.AWS_BUCKET,
          Delete: { Objects: keys.slice(i, i + 1000).map((key) => ({ Key: normalizeKey(key) })), Quiet: true },
        }),
      );
    }
    return;
  }
  await Promise.all(keys.map((key) => deleteFile(key)));
}

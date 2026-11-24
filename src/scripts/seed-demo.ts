/**
 * Fills a dev database with fictional demo boxes (approved, pending and rejected) and
 * generated 16:9 WebP banners, so the homepage and admin screens have data before T6/T8.
 *
 * `npm run db:seed:demo`            create or update the demo boxes
 * `npm run db:seed:demo -- --reset` remove every demo box and its banner
 *
 * Demo boxes are the ones whose banner lives under `demo/` (on S3 or in UPLOAD_DIR); real boxes are never touched.
 * Refuses to run when NODE_ENV is production.
 */
import sharp from "sharp";
import { env } from "../app/config/env.js";
import { prisma } from "../app/core/lib/prisma.js";
import { deleteFiles, putFile, usesS3 } from "../app/core/lib/storage.js";
import type { BoxStatus } from "../generated/prisma/client.js";

const DEMO_DIR = "demo";
const BANNER_WIDTH = 1280;
const BANNER_HEIGHT = 720;
const COUNTS: Record<BoxStatus, number> = { APPROVED: 64, PENDING: 10, REJECTED: 4 };

const FIRST = [
  "Lumen",
  "Frame",
  "Pixel",
  "Nova",
  "Reel",
  "Motion",
  "Vivid",
  "Echo",
  "Prism",
  "Flux",
  "Orbit",
  "Kine",
  "Story",
  "Dream",
  "Cine",
  "Spark",
  "Aurora",
  "Velvet",
  "Neon",
  "Drift",
];
const SECOND = ["AI", "Studio", "Forge", "Lab", "Cut", "Gen", "Flow", "Cast", "Shot", "Verse"];
const TAGLINES = [
  "Text to video in seconds",
  "AI avatars that talk",
  "Cinematic shots from a prompt",
  "Edit video by editing text",
  "Lip-sync and dubbing",
  "Music videos on autopilot",
  "Product ads from a URL",
  "Animate any image",
  "Shorts from long videos",
  "Storyboards to motion",
];

/** Small seeded PRNG (mulberry32) so every run produces the same demo set. */
function createRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const escapeXml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function bannerSvg(name: string, tagline: string, hue: number) {
  const from = `hsl(${hue}, 75%, 45%)`;
  const to = `hsl(${(hue + 60) % 360}, 80%, 30%)`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${BANNER_WIDTH}" height="${BANNER_HEIGHT}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${from}"/>
      <stop offset="1" stop-color="${to}"/>
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
  <circle cx="1080" cy="140" r="260" fill="#fff" fill-opacity="0.08"/>
  <circle cx="160" cy="660" r="200" fill="#000" fill-opacity="0.12"/>
  <polygon points="590,250 590,390 710,320" fill="#fff" fill-opacity="0.9"/>
  <text x="640" y="500" text-anchor="middle" font-family="Arial, Helvetica, sans-serif"
    font-size="84" font-weight="700" fill="#fff">${escapeXml(name)}</text>
  <text x="640" y="570" text-anchor="middle" font-family="Arial, Helvetica, sans-serif"
    font-size="36" fill="#fff" fill-opacity="0.85">${escapeXml(tagline)}</text>
</svg>`;
}

const toSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

async function seedDemo() {
  const random = createRandom(20261118);
  const pairs = FIRST.flatMap((first) => SECOND.map((second) => `${first} ${second}`));
  for (let i = pairs.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pairs[i], pairs[j]] = [pairs[j]!, pairs[i]!];
  }

  const statuses = (Object.keys(COUNTS) as BoxStatus[]).flatMap((status) =>
    Array.from({ length: COUNTS[status] }, () => status),
  );
  const now = Date.now();
  let index = 0;
  for (const status of statuses) {
    const name = pairs[index]!;
    const slug = `demo-${toSlug(name)}`;
    const tagline = TAGLINES[index % TAGLINES.length]!;
    const hue = Math.floor(random() * 360);
    // Skewed so a few boxes lead the ranking and many have few clicks; some ties at 0.
    const clickCount = status === "APPROVED" ? Math.floor(random() ** 3 * 25000) : 0;
    const createdAt = new Date(now - Math.floor(random() * 90) * 24 * 60 * 60 * 1000);
    index++;

    const bannerPath = `${DEMO_DIR}/${slug}.webp`;
    const banner = await sharp(Buffer.from(bannerSvg(name, tagline, hue)))
      .webp({ quality: 80 })
      .toBuffer();
    await putFile(bannerPath, banner, "image/webp");

    const data = {
      name,
      websiteUrl: `https://${toSlug(name)}.example`,
      // Every other box gets a tagline so the directory shows both kinds of card.
      tagline: index % 2 === 0 ? tagline : null,
      bannerPath,
      status,
      clickCount,
      createdAt,
    };
    await prisma.box.upsert({ where: { slug }, create: { slug, ...data }, update: data });
  }

  const summary = Object.entries(COUNTS)
    .map(([status, count]) => `${count} ${status.toLowerCase()}`)
    .join(", ");
  console.log(`Demo boxes ready: ${summary}. Banners in ${usesS3() ? "S3" : env.UPLOAD_DIR}/${DEMO_DIR}/`);
}

async function resetDemo() {
  const where = { bannerPath: { startsWith: `${DEMO_DIR}/` } };
  const banners = await prisma.box.findMany({ where, select: { bannerPath: true } });
  const { count } = await prisma.box.deleteMany({ where });
  await deleteFiles([...new Set(banners.flatMap((box) => (box.bannerPath ? [box.bannerPath] : [])))]);
  console.log(`Removed ${count} demo boxes and their banners.`);
}

if (env.NODE_ENV === "production") {
  console.error("Refusing to seed demo data in production.");
  process.exitCode = 1;
} else {
  try {
    await (process.argv.includes("--reset") ? resetDemo() : seedDemo());
  } catch (error) {
    console.error("Demo seed failed:", error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

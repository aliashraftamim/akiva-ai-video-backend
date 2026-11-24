import { existsSync } from "node:fs";
import { readFile, readdir, rm } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app/app.js";
import { env } from "../../src/app/config/env.js";
import { prisma } from "../../src/app/core/lib/prisma.js";
import { SUBMISSIONS_PER_WINDOW } from "../../src/app/modules/box/box.module.js";
import { BANNER_DIR, BANNER_HEIGHT, BANNER_WIDTH } from "../../src/app/modules/box/box.service.js";

const bannerDir = path.join(env.UPLOAD_DIR, BANNER_DIR);

// The submission limiter counts per client IP (req.ip comes from X-Forwarded-For with
// `trust proxy` 1), so each test uses its own IP to stay independent.
let ipCounter = 0;
const nextIp = () => `198.51.100.${++ipCounter}`;

let png: Buffer;

type Fields = {
  name?: string;
  websiteUrl?: string;
  website?: string;
  tagline?: string;
  description?: string;
  accentColor?: string;
  /** Sent as repeated multipart fields, like the frontend does. */
  highlights?: string[];
  ctaLabel?: string;
};
type File = { buffer: Buffer; filename: string; contentType: string } | null;

function submit(fields: Fields = {}, file?: File, ip = nextIp()) {
  const req = request(app).post("/api/v1/boxes").set("X-Forwarded-For", ip);
  const values = { name: "Frameforge", websiteUrl: "https://frameforge.ai", ...fields };
  for (const [key, value] of Object.entries(values)) {
    for (const item of Array.isArray(value) ? value : [value]) if (item !== undefined) req.field(key, item);
  }
  const banner = file === undefined ? { buffer: png, filename: "banner.png", contentType: "image/png" } : file;
  if (banner) req.attach("banner", banner.buffer, { filename: banner.filename, contentType: banner.contentType });
  return req;
}

const bannerFiles = async () => (existsSync(bannerDir) ? readdir(bannerDir) : []);

beforeAll(async () => {
  png = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#ff6633" } })
    .png()
    .toBuffer();
});

beforeEach(async () => {
  await prisma.box.deleteMany();
  await rm(bannerDir, { recursive: true, force: true });
});

afterAll(async () => {
  await prisma.box.deleteMany();
  await rm(bannerDir, { recursive: true, force: true });
  await prisma.$disconnect();
});

describe("POST /api/v1/boxes", () => {
  it("saves a valid submission as PENDING with a 1280x720 WebP banner", async () => {
    const res = await submit({ name: "  Frameforge AI ", websiteUrl: "https://frameforge.ai/tools" });

    expect(res.status).toBe(201);
    const box = await prisma.box.findFirstOrThrow();
    expect(box).toMatchObject({
      name: "Frameforge AI",
      slug: "frameforge-ai",
      websiteUrl: "https://frameforge.ai/tools",
      status: "PENDING",
      clickCount: 0,
    });
    expect(box.bannerPath).toMatch(/^banners\/[0-9a-f-]{36}\.webp$/);

    // Read into a buffer: sharp(path) keeps the file open on Windows, so the cleanup rm fails with EBUSY.
    const meta = await sharp(await readFile(path.join(env.UPLOAD_DIR, box.bannerPath))).metadata();
    expect(meta).toMatchObject({ format: "webp", width: BANNER_WIDTH, height: BANNER_HEIGHT });
  });

  it("saves the optional tagline and description, and null when left out", async () => {
    await submit({ name: "With Text", tagline: " Videos in seconds ", description: "Prompt in,\nclip out." });
    await submit({ name: "Without Text" });

    const boxes = await prisma.box.findMany({ orderBy: { createdAt: "asc" } });
    expect(boxes.map((b) => [b.tagline, b.description])).toEqual([
      ["Videos in seconds", "Prompt in, clip out."],
      [null, null],
    ]);
  });

  it("saves the card style: colour, highlights and button text", async () => {
    await submit({
      name: "Styled",
      accentColor: "emerald",
      highlights: [" 4K export ", "", "Free trial"],
      ctaLabel: " Try free ",
    });
    await submit({ name: "One Highlight", highlights: ["Only one"] });
    await submit({ name: "Plain" });

    const boxes = await prisma.box.findMany({ orderBy: { createdAt: "asc" } });
    expect(boxes.map((b) => [b.accentColor, b.highlights, b.ctaLabel])).toEqual([
      ["emerald", ["4K export", "Free trial"], "Try free"],
      [null, ["Only one"], null],
      [null, [], null],
    ]);
  });

  it.each([
    ["accentColor", { accentColor: "neon" }],
    ["highlights", { highlights: ["a", "b", "c", "d"] }],
    ["highlights", { highlights: ["x".repeat(41)] }],
    ["ctaLabel", { ctaLabel: "x".repeat(25) }],
  ])("returns 400 for an invalid %s", async (field, fields) => {
    const res = await submit(fields);

    expect(res.status).toBe(400);
    expect(res.body.errors.fieldErrors[field]).toEqual([expect.any(String)]);
    expect(await prisma.box.count()).toBe(0);
  });

  it("returns 400 for a tagline over the limit", async () => {
    const res = await submit({ tagline: "x".repeat(81) });

    expect(res.status).toBe(400);
    expect(res.body.errors.fieldErrors.tagline).toEqual([expect.any(String)]);
    expect(await prisma.box.count()).toBe(0);
  });

  it("does not show the submission in the public list", async () => {
    await submit();
    const res = await request(app).get("/api/v1/boxes");

    expect(res.body.total).toBe(0);
  });

  it("gives a taken slug a random suffix", async () => {
    expect((await submit({ name: "Same Name" })).status).toBe(201);
    expect((await submit({ name: "Same Name" })).status).toBe(201);

    const slugs = (await prisma.box.findMany({ orderBy: { createdAt: "asc" } })).map((b) => b.slug);
    expect(slugs[0]).toBe("same-name");
    expect(slugs[1]).toMatch(/^same-name-[0-9a-f]{6}$/);
  });

  it.each([["ftp://frameforge.ai"], ["javascript:alert(1)"], ["frameforge.ai"]])(
    "returns 400 for the link %s and saves nothing",
    async (websiteUrl) => {
      const res = await submit({ websiteUrl });

      expect(res.status).toBe(400);
      expect(res.body.message).toBe("Validation failed");
      expect(res.body.errors.fieldErrors.websiteUrl).toEqual([expect.any(String)]);
      expect(await prisma.box.count()).toBe(0);
      expect(await bannerFiles()).toEqual([]);
    },
  );

  it("returns every field error at once when fields and banner are missing", async () => {
    const res = await submit({ name: "", websiteUrl: "" }, null);

    expect(res.status).toBe(400);
    expect(Object.keys(res.body.errors.fieldErrors).sort()).toEqual(["banner", "name", "websiteUrl"]);
  });

  it("returns 400 for a declared type that is not JPEG/PNG/WebP", async () => {
    const res = await submit({}, { buffer: Buffer.from("GIF89a"), filename: "banner.gif", contentType: "image/gif" });

    expect(res.status).toBe(400);
    expect(res.body.errors.fieldErrors.banner).toEqual(["Use a JPEG, PNG or WebP image."]);
    expect(await prisma.box.count()).toBe(0);
  });

  it("returns 400 when the file only claims to be an image", async () => {
    const res = await submit(
      {},
      { buffer: Buffer.from("<script>alert(1)</script>"), filename: "x.png", contentType: "image/png" },
    );

    expect(res.status).toBe(400);
    expect(res.body.errors.fieldErrors.banner).toEqual([expect.any(String)]);
    expect(await prisma.box.count()).toBe(0);
    expect(await bannerFiles()).toEqual([]);
  });

  it("returns 413 for a file over MAX_UPLOAD_MB", async () => {
    const big = Buffer.alloc(env.MAX_UPLOAD_MB * 1024 * 1024 + 1);
    const res = await submit({}, { buffer: big, filename: "big.png", contentType: "image/png" });

    expect(res.status).toBe(413);
    expect(res.body.message).toMatch(/MB or smaller/);
    expect(await prisma.box.count()).toBe(0);
  });

  it("returns 400 for a file in an unexpected field", async () => {
    const res = await request(app)
      .post("/api/v1/boxes")
      .set("X-Forwarded-For", nextIp())
      .field("name", "Frameforge")
      .field("websiteUrl", "https://frameforge.ai")
      .attach("avatar", png, { filename: "a.png", contentType: "image/png" });

    expect(res.status).toBe(400);
    expect(await prisma.box.count()).toBe(0);
  });

  it("rejects a filled honeypot and saves nothing", async () => {
    const res = await submit({ website: "https://spam.example" });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Submission rejected." });
    expect(await prisma.box.count()).toBe(0);
    expect(await bannerFiles()).toEqual([]);
  });

  it("accepts an empty honeypot", async () => {
    expect((await submit({ website: "" })).status).toBe(201);
  });

  it(`returns 429 after ${SUBMISSIONS_PER_WINDOW} accepted submissions from one IP`, async () => {
    const ip = nextIp();
    for (let i = 0; i < SUBMISSIONS_PER_WINDOW; i++) {
      expect((await submit({ name: `Box ${i}` }, undefined, ip)).status).toBe(201);
    }

    const limited = await submit({ name: "One too many" }, undefined, ip);
    expect(limited.status).toBe(429);
    expect(limited.body.message).toMatch(/Too many submissions/);
    expect(await prisma.box.count()).toBe(SUBMISSIONS_PER_WINDOW);

    // Another IP is not affected.
    expect((await submit({ name: "Other visitor" })).status).toBe(201);
  });

  it("does not count rejected submissions toward the limit", async () => {
    const ip = nextIp();
    for (let i = 0; i < SUBMISSIONS_PER_WINDOW + 2; i++) {
      expect((await submit({ websiteUrl: "nope" }, undefined, ip)).status).toBe(400);
    }

    expect((await submit({}, undefined, ip)).status).toBe(201);
  });
});

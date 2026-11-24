import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { env } from "../../config/env.js";
import { HttpError } from "../../core/middlewares/error-handler.js";
import {
  BANNER_HEIGHT,
  BANNER_WIDTH,
  bannerFilePath,
  bannerUrl,
  escapeLike,
  processBanner,
  toAdminBox,
  toPublicBox,
  toSlug,
} from "./box.service.js";

const image = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#3366ff" } });

describe("toSlug", () => {
  it.each([
    ["Frameforge AI", "frameforge-ai"],
    ["  Kling 100% AI!! ", "kling-100-ai"],
    ["Café Vidéo", "cafe-video"],
    ["বাংলা", "box"],
    ["---", "box"],
    ["a".repeat(100), "a".repeat(60)],
  ])("turns %j into %j", (name, slug) => {
    expect(toSlug(name)).toBe(slug);
  });
});

describe("processBanner", () => {
  it.each([
    ["png", image(400, 900).png()],
    ["jpeg", image(3000, 500).jpeg()],
    ["webp", image(1280, 720).webp()],
  ])("converts a %s to a %dx%d WebP", async (_format, source) => {
    const output = await processBanner(await source.toBuffer());
    const meta = await sharp(output).metadata();

    expect(meta).toMatchObject({ format: "webp", width: BANNER_WIDTH, height: BANNER_HEIGHT });
  });

  it.each([
    ["random bytes", Buffer.from("not an image at all")],
    ["an empty file", Buffer.alloc(0)],
  ])("rejects %s with a banner field error", async (_label, input) => {
    const error = await processBanner(input).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 400, fieldErrors: { banner: [expect.any(String)] } });
  });

  it("rejects a real image in a format other than JPEG/PNG/WebP", async () => {
    const gif = await image(10, 10).gif().toBuffer();

    await expect(processBanner(gif)).rejects.toMatchObject({ status: 400 });
  });
});

describe("escapeLike", () => {
  it.each([
    ["sora", "sora"],
    ["100%", "100\\%"],
    ["a_b", "a\\_b"],
    ["back\\slash", "back\\\\slash"],
  ])("escapes %s", (input, expected) => {
    expect(escapeLike(input)).toBe(expected);
  });
});

describe("bannerUrl", () => {
  it.each([
    ["banners/a.webp", "/uploads/banners/a.webp"],
    ["/banners/a.webp", "/uploads/banners/a.webp"],
    ["banners\\a.webp", "/uploads/banners/a.webp"],
  ])("maps %s to %s", (input, expected) => {
    expect(bannerUrl(input)).toBe(expected);
  });
});

describe("bannerFilePath", () => {
  const root = path.resolve(env.UPLOAD_DIR);

  it("resolves a stored banner inside UPLOAD_DIR", () => {
    expect(bannerFilePath("banners/a.webp")).toBe(path.join(root, "banners", "a.webp"));
  });

  it.each([["../secret.txt"], ["banners/../../x"], [path.resolve(root, "..", "x.webp")], [""], ["."]])(
    "refuses %j, which is not a file inside UPLOAD_DIR",
    (bannerPath) => {
      expect(bannerFilePath(bannerPath)).toBeNull();
    },
  );
});

describe("toAdminBox", () => {
  it("adds the moderation fields to the public shape", () => {
    const createdAt = new Date("2026-11-01T10:00:00Z");
    const box = {
      id: "b1",
      name: "Sora",
      slug: "sora",
      tagline: "Text to video",
      description: null,
      accentColor: "rose",
      highlights: ["4K export"],
      ctaLabel: null,
      bannerPath: "banners/sora.webp",
      clickCount: 7,
      websiteUrl: "https://example.com",
      status: "PENDING" as const,
      createdAt,
    };

    expect(toAdminBox(box)).toEqual({
      id: "b1",
      name: "Sora",
      slug: "sora",
      tagline: "Text to video",
      description: null,
      accentColor: "rose",
      highlights: ["4K export"],
      ctaLabel: null,
      bannerUrl: "/uploads/banners/sora.webp",
      clickCount: 7,
      websiteUrl: "https://example.com",
      status: "PENDING",
      createdAt,
    });
  });
});

describe("toPublicBox", () => {
  it("exposes only public fields", () => {
    const box = {
      id: "b1",
      name: "Sora",
      slug: "sora",
      tagline: null,
      description: "Turns prompts into clips.",
      accentColor: null,
      highlights: [],
      ctaLabel: "Try free",
      bannerPath: "sora.webp",
      clickCount: 7,
      websiteUrl: "https://example.com",
      status: "PENDING",
    };

    expect(toPublicBox(box)).toEqual({
      id: "b1",
      name: "Sora",
      slug: "sora",
      tagline: null,
      description: "Turns prompts into clips.",
      accentColor: null,
      highlights: [],
      ctaLabel: "Try free",
      bannerUrl: "/uploads/sora.webp",
      clickCount: 7,
    });
  });
});

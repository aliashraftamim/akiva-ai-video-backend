import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../../src/app/app.js";
import type { BoxStatus } from "../../src/generated/prisma/client.js";
import { prisma } from "../../src/app/core/lib/prisma.js";
import { DEFAULT_PAGE_SIZE } from "../../src/app/modules/box/dto/box.dto.js";

const base = new Date("2026-01-01T00:00:00Z").getTime();
const at = (minutes: number) => new Date(base + minutes * 60_000);

let counter = 0;
const box = (name: string, status: BoxStatus, clickCount: number, createdMinute: number) => ({
  name,
  slug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${++counter}`,
  websiteUrl: `https://example.com/${counter}`,
  bannerPath: `banners/${counter}.webp`,
  status,
  clickCount,
  createdAt: at(createdMinute),
});

const fixtures = [
  box("Sora Studio", "APPROVED", 50, 1),
  box("Runway", "APPROVED", 100, 2),
  box("Pika Old", "APPROVED", 10, 3),
  box("Pika New", "APPROVED", 10, 4),
  box("Kling 100% AI", "APPROVED", 0, 5),
  box("Hidden Pending Sora", "PENDING", 999, 6),
  box("Hidden Rejected Sora", "REJECTED", 500, 7),
];

const approvedRanked = ["Runway", "Sora Studio", "Pika New", "Pika Old", "Kling 100% AI"];

const list = (query: Record<string, string> = {}) => request(app).get("/api/v1/boxes").query(query);
const names = (res: request.Response) => (res.body.items as { name: string }[]).map((b) => b.name);

beforeAll(async () => {
  await prisma.box.deleteMany();
  await prisma.box.createMany({ data: fixtures });
});

afterAll(async () => {
  await prisma.box.deleteMany();
  await prisma.$disconnect();
});

describe("GET /api/v1/boxes", () => {
  it("returns approved boxes only, ranked by clicks then newest", async () => {
    const res = await list();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: DEFAULT_PAGE_SIZE, total: approvedRanked.length });
    expect(names(res)).toEqual(approvedRanked);
  });

  it("never exposes pending or rejected boxes, even when they match a search", async () => {
    const res = await list({ q: "hidden" });

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
    expect(res.body.items).toEqual([]);
  });

  it("returns only the PublicBox fields", async () => {
    const res = await list({ q: "runway" });
    const runway = fixtures.find((b) => b.name === "Runway")!;
    const { id } = await prisma.box.findUniqueOrThrow({ where: { slug: runway.slug } });

    expect(res.body.items).toEqual([
      {
        id,
        name: "Runway",
        slug: runway.slug,
        tagline: null,
        description: null,
        accentColor: null,
        highlights: [],
        ctaLabel: null,
        bannerUrl: `/uploads/${runway.bannerPath}`,
        clickCount: 100,
      },
    ]);
  });

  it("paginates without overlap and reports the full total", async () => {
    const pages = await Promise.all([1, 2, 3].map((page) => list({ page: String(page), pageSize: "2" })));

    expect(pages.map((p) => p.status)).toEqual([200, 200, 200]);
    expect(pages.map((p) => p.body.total)).toEqual([5, 5, 5]);
    expect(pages.map((p) => p.body.page)).toEqual([1, 2, 3]);
    expect(pages.flatMap(names)).toEqual(approvedRanked);
  });

  it("returns an empty page past the end", async () => {
    const res = await list({ page: "9", pageSize: "2" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ page: 9, pageSize: 2, total: 5, items: [] });
  });

  it("searches names case-insensitively and keeps the ranking", async () => {
    const res = await list({ q: "PIKA" });

    expect(names(res)).toEqual(["Pika New", "Pika Old"]);
    expect(res.body.total).toBe(2);
  });

  it("treats LIKE wildcards in the search as literal characters", async () => {
    expect(names(await list({ q: "_" }))).toEqual([]);
    expect(names(await list({ q: "\\" }))).toEqual([]);
    expect(names(await list({ q: "100%" }))).toEqual(["Kling 100% AI"]);
    expect(names(await list({ q: "%" }))).toEqual(["Kling 100% AI"]);
  });

  it("ignores a blank search", async () => {
    expect(names(await list({ q: "   " }))).toEqual(approvedRanked);
  });

  it.each([[{ page: "0" }], [{ page: "abc" }], [{ pageSize: "51" }], [{ pageSize: "0" }], [{ q: "x".repeat(101) }]])(
    "returns 400 for %o",
    async (query) => {
      const res = await list(query);

      expect(res.status).toBe(400);
      expect(res.body.message).toBe("Validation failed");
    },
  );
});

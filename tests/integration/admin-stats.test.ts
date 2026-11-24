import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../../src/app/app.js";
import type { BoxStatus } from "../../src/generated/prisma/client.js";
import { prisma } from "../../src/app/core/lib/prisma.js";
import { seedAdmin } from "../../src/app/modules/admin/admin.service.js";
import {
  CLICK_DAYS,
  TOP_BOXES_LIMIT,
  getAdminStats,
  startOfUtcDay,
} from "../../src/app/modules/stats/stats.service.js";

const email = "stats-admin@apvid.test";
const password = "stats-password-123";
const DAY_MS = 24 * 60 * 60 * 1000;

let counter = 0;
const box = (name: string, status: BoxStatus, clickCount: number) => ({
  name,
  slug: `stats-${++counter}`,
  websiteUrl: `https://example.com/${counter}`,
  bannerPath: `banners/stats-${counter}.webp`,
  status,
  clickCount,
  createdAt: new Date(Date.UTC(2026, 0, 1, 0, counter)),
});

// 12 approved (more than TOP_BOXES_LIMIT), 2 pending, 1 rejected.
const approved = Array.from({ length: 12 }, (_, i) => box(`Approved ${i + 1}`, "APPROVED", (i + 1) * 10));
const fixtures = [
  ...approved,
  box("Pending A", "PENDING", 0),
  box("Pending B", "PENDING", 0),
  box("Rejected", "REJECTED", 5000),
];

const today = startOfUtcDay(new Date());
const daysAgo = (days: number, hour = 12) => new Date(today.getTime() - days * DAY_MS + hour * 60 * 60 * 1000);

let loginIp = 0;
const loggedIn = async () => {
  const agent = request.agent(app);
  await agent
    .post("/api/v1/auth/login")
    .set("X-Forwarded-For", `198.51.100.${++loginIp}`)
    .send({ email, password })
    .expect(200);
  return agent;
};

beforeAll(async () => {
  await prisma.box.deleteMany();
  await prisma.article.deleteMany();
  await prisma.admin.deleteMany();
  await seedAdmin(prisma, { email, password });

  await prisma.box.createMany({ data: fixtures });
  const [first, second] = await prisma.box.findMany({ where: { status: "APPROVED" }, take: 2, orderBy: { id: "asc" } });

  await prisma.click.createMany({
    data: [
      // today: 2 (one at the very first millisecond of the day)
      { boxId: first!.id, ipHash: "a", createdAt: today },
      { boxId: second!.id, ipHash: "b", createdAt: daysAgo(0, 1) },
      // yesterday: 1
      { boxId: first!.id, ipHash: "c", createdAt: daysAgo(1) },
      // oldest day in the window: 3
      ...["d", "e", "f"].map((ipHash) => ({ boxId: second!.id, ipHash, createdAt: daysAgo(CLICK_DAYS - 1, 0) })),
      // last millisecond before the window: not counted
      { boxId: first!.id, ipHash: "g", createdAt: new Date(daysAgo(CLICK_DAYS - 1, 0).getTime() - 1) },
      // far past: not counted
      { boxId: first!.id, ipHash: "h", createdAt: daysAgo(90) },
    ],
  });

  await prisma.article.createMany({
    data: [
      { title: "Published", slug: "stats-published", content: "x", publishedAt: new Date() },
      { title: "Draft", slug: "stats-draft", content: "x" },
    ],
  });
});

afterAll(async () => {
  await prisma.box.deleteMany();
  await prisma.article.deleteMany();
  await prisma.admin.deleteMany();
  await prisma.$disconnect();
});

describe("GET /api/v1/admin/stats", () => {
  it("returns 401 without the admin cookie", async () => {
    const res = await request(app).get("/api/v1/admin/stats");

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Not logged in");
  });

  it("returns 401 for an invalid token", async () => {
    const res = await request(app).get("/api/v1/admin/stats").set("Cookie", "apvid_token=not-a-jwt");

    expect(res.status).toBe(401);
  });

  it("returns totals that match the fixtures", async () => {
    const res = await (await loggedIn()).get("/api/v1/admin/stats");

    expect(res.status).toBe(200);
    expect(res.body.totals).toEqual({
      boxes: 15,
      approved: 12,
      pending: 2,
      articles: 2, // drafts included
      clicks: approved.reduce((sum, b) => sum + b.clickCount, 0), // rejected boxes' clicks excluded
    });
  });

  it("returns the top approved boxes as PublicBox, ranked by clicks", async () => {
    const res = await (await loggedIn()).get("/api/v1/admin/stats");
    const topBoxes = res.body.topBoxes as { name: string; clickCount: number; bannerUrl: string }[];

    expect(topBoxes).toHaveLength(TOP_BOXES_LIMIT);
    expect(topBoxes.map((b) => b.name)).toEqual(
      Array.from({ length: TOP_BOXES_LIMIT }, (_, i) => `Approved ${12 - i}`),
    );
    expect(Object.keys(topBoxes[0]!).sort()).toEqual([
      "accentColor",
      "bannerUrl",
      "clickCount",
      "ctaLabel",
      "description",
      "highlights",
      "id",
      "name",
      "slug",
      "tagline",
    ]);
    expect(topBoxes[0]).toMatchObject({ clickCount: 120, bannerUrl: "/uploads/banners/stats-12.webp" });
  });

  it("returns clicks per UTC day for the last 30 days, zero-filled", async () => {
    const res = await (await loggedIn()).get("/api/v1/admin/stats");
    const days = res.body.clicksPerDay as { date: string; count: number }[];
    const day = (offset: number) => daysAgo(offset).toISOString().slice(0, 10);

    expect(days).toHaveLength(CLICK_DAYS);
    expect(days[0]).toEqual({ date: day(CLICK_DAYS - 1), count: 3 });
    expect(days.at(-2)).toEqual({ date: day(1), count: 1 });
    expect(days.at(-1)).toEqual({ date: day(0), count: 2 });
    expect(days.reduce((sum, d) => sum + d.count, 0)).toBe(6);
    expect(new Set(days.map((d) => d.date)).size).toBe(CLICK_DAYS);
  });
});

describe("getAdminStats", () => {
  it("returns zeros and an empty ranking for an empty database", async () => {
    await prisma.$transaction([prisma.box.deleteMany(), prisma.article.deleteMany()]);

    const stats = await getAdminStats();

    expect(stats.totals).toEqual({ boxes: 0, approved: 0, pending: 0, articles: 0, clicks: 0 });
    expect(stats.topBoxes).toEqual([]);
    expect(stats.clicksPerDay).toHaveLength(CLICK_DAYS);
    expect(stats.clicksPerDay.every((d) => d.count === 0)).toBe(true);
  });
});

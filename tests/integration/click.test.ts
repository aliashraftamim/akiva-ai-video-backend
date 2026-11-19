import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app/app.js";
import type { BoxStatus } from "../../src/generated/prisma/client.js";
import { prisma } from "../../src/app/core/lib/prisma.js";
import { CLICK_DEDUPE_MS, hashIp, recordClick } from "../../src/app/modules/click/click.service.js";

const BROWSER =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

let counter = 0;
const createBox = (status: BoxStatus = "APPROVED") => {
  const n = ++counter;
  return prisma.box.create({
    data: {
      name: `Click Box ${n}`,
      slug: `click-box-${n}`,
      websiteUrl: `https://example.com/tool-${n}?ref=apvid`,
      bannerPath: `banners/click-${n}.webp`,
      status,
    },
  });
};

/** Each test uses its own IPs so nothing leaks between tests. */
let ipCounter = 0;
const nextIp = () => `198.51.100.${++ipCounter}`;

const go = (id: string, ip: string, userAgent: string | null = BROWSER) => {
  const req = request(app).get(`/api/v1/go/${id}`).set("X-Forwarded-For", ip);
  return userAgent === null ? req.unset("User-Agent") : req.set("User-Agent", userAgent);
};

const countOf = async (id: string) => (await prisma.box.findUniqueOrThrow({ where: { id } })).clickCount;

beforeEach(async () => {
  await prisma.box.deleteMany();
});

afterAll(async () => {
  await prisma.box.deleteMany();
  await prisma.$disconnect();
});

describe("GET /api/v1/go/:id", () => {
  it("redirects 302 to the website and counts the click", async () => {
    const box = await createBox();
    const res = await go(box.id, nextIp());

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(box.websiteUrl);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(await countOf(box.id)).toBe(1);
    expect(await prisma.click.count({ where: { boxId: box.id } })).toBe(1);
  });

  it("counts one click per IP per box within 24 hours", async () => {
    const box = await createBox();
    const ip = nextIp();

    for (let i = 0; i < 3; i++) expect((await go(box.id, ip)).status).toBe(302);

    expect(await countOf(box.id)).toBe(1);
    expect(await prisma.click.count({ where: { boxId: box.id } })).toBe(1);
  });

  it("counts simultaneous requests from one IP once", async () => {
    const box = await createBox();
    const ip = nextIp();

    const responses = await Promise.all(Array.from({ length: 8 }, () => go(box.id, ip)));

    expect(responses.map((r) => r.status)).toEqual(Array(8).fill(302));
    expect(await countOf(box.id)).toBe(1);
  });

  it("counts different IPs separately", async () => {
    const box = await createBox();

    await go(box.id, nextIp());
    await go(box.id, nextIp());

    expect(await countOf(box.id)).toBe(2);
  });

  it("counts the same IP separately on different boxes", async () => {
    const [a, b] = [await createBox(), await createBox()];
    const ip = nextIp();

    await go(a.id, ip);
    await go(b.id, ip);

    expect(await countOf(a.id)).toBe(1);
    expect(await countOf(b.id)).toBe(1);
  });

  it("counts the same IP again once 24 hours have passed", async () => {
    const box = await createBox();
    const ip = nextIp();
    await prisma.click.create({
      data: { boxId: box.id, ipHash: hashIp(ip), createdAt: new Date(Date.now() - CLICK_DEDUPE_MS - 60_000) },
    });

    await go(box.id, ip);

    expect(await countOf(box.id)).toBe(1);
    expect(await prisma.click.count({ where: { boxId: box.id } })).toBe(2);
  });

  it("does not count again just before the 24 hours are up", async () => {
    const box = await createBox();
    const ip = nextIp();
    await prisma.click.create({
      data: { boxId: box.id, ipHash: hashIp(ip), createdAt: new Date(Date.now() - CLICK_DEDUPE_MS + 60_000) },
    });

    await go(box.id, ip);

    expect(await countOf(box.id)).toBe(0);
  });

  it.each([
    ["Googlebot", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"],
    ["a link preview", "facebookexternalhit/1.1"],
    ["curl", "curl/8.5.0"],
    ["a missing user agent", null],
  ])("redirects %s without counting", async (_label, userAgent) => {
    const box = await createBox();
    const res = await go(box.id, nextIp(), userAgent);

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(box.websiteUrl);
    expect(await countOf(box.id)).toBe(0);
    expect(await prisma.click.count()).toBe(0);
  });

  it("does not count HEAD requests", async () => {
    const box = await createBox();
    const res = await request(app)
      .head(`/api/v1/go/${box.id}`)
      .set("X-Forwarded-For", nextIp())
      .set("User-Agent", BROWSER);

    expect(res.status).toBe(302);
    expect(await countOf(box.id)).toBe(0);
  });

  it("stores only a salted hash of the IP and a truncated user agent, never the raw IP", async () => {
    const box = await createBox();
    const ip = nextIp();
    const longUa = `${BROWSER} ${"x".repeat(400)}`;

    await go(box.id, ip, longUa);

    const click = await prisma.click.findFirstOrThrow({ where: { boxId: box.id } });
    expect(click.ipHash).toBe(hashIp(ip));
    expect(click.ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(click.userAgent).toBe(longUa.slice(0, 255));
    expect(JSON.stringify(click)).not.toContain(ip);
  });

  it.each<BoxStatus>(["PENDING", "REJECTED"])("returns 404 for a %s box and counts nothing", async (status) => {
    const box = await createBox(status);
    const res = await go(box.id, nextIp());

    expect(res.status).toBe(404);
    expect(res.headers.location).toBeUndefined();
    expect(res.body).toEqual({ message: "Box not found" });
    expect(await countOf(box.id)).toBe(0);
  });

  it("returns 404 for an unknown id", async () => {
    const res = await go("does-not-exist", nextIp());

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Box not found" });
  });
});

describe("recordClick", () => {
  it("returns whether the click was counted", async () => {
    const box = await createBox();
    const ip = nextIp();

    expect(await recordClick({ boxId: box.id, ip, userAgent: BROWSER })).toBe(true);
    expect(await recordClick({ boxId: box.id, ip, userAgent: BROWSER })).toBe(false);
  });

  it("stores no user agent when none is given", async () => {
    const box = await createBox();

    await recordClick({ boxId: box.id, ip: nextIp() });

    expect((await prisma.click.findFirstOrThrow({ where: { boxId: box.id } })).userAgent).toBeNull();
  });
});

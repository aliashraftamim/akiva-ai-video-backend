import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app/app.js";
import { env } from "../../src/app/config/env.js";
import { prisma } from "../../src/app/core/lib/prisma.js";
import { seedAdmin } from "../../src/app/modules/admin/admin.service.js";
import { BANNER_DIR } from "../../src/app/modules/box/box.service.js";
import type { BoxStatus } from "../../src/generated/prisma/client.js";

const email = "admin@apvid.test";
const password = "correct-password-123";
const bannerDir = path.join(env.UPLOAD_DIR, BANNER_DIR);

let agent: ReturnType<typeof request.agent>;
let boxCounter = 0;

/** A box straight in the database, with a real banner file unless `file` is false. */
async function makeBox(status: BoxStatus, extra: { createdAt?: Date; file?: boolean } = {}) {
  const n = ++boxCounter;
  const bannerPath = `${BANNER_DIR}/box-${n}.webp`;
  if (extra.file !== false) {
    await mkdir(bannerDir, { recursive: true });
    await writeFile(path.join(env.UPLOAD_DIR, bannerPath), "webp");
  }
  return prisma.box.create({
    data: {
      name: `Box ${n}`,
      slug: `box-${n}`,
      websiteUrl: `https://box${n}.example.com`,
      bannerPath,
      status,
      ...(extra.createdAt ? { createdAt: extra.createdAt } : {}),
    },
  });
}

const bannerExists = (bannerPath: string) => existsSync(path.join(env.UPLOAD_DIR, bannerPath));

beforeAll(async () => {
  await prisma.admin.deleteMany();
  await seedAdmin(prisma, { email, password });
  agent = request.agent(app);
  await agent.post("/api/v1/auth/login").set("X-Forwarded-For", "192.0.2.10").send({ email, password }).expect(200);
});

beforeEach(async () => {
  await prisma.box.deleteMany();
  await rm(bannerDir, { recursive: true, force: true });
});

afterAll(async () => {
  await prisma.box.deleteMany();
  await prisma.admin.deleteMany();
  await rm(bannerDir, { recursive: true, force: true });
  await prisma.$disconnect();
});

describe("without the admin cookie", () => {
  it.each([
    ["GET", "/api/v1/admin/boxes"],
    ["PATCH", "/api/v1/admin/boxes/any-id"],
    ["DELETE", "/api/v1/admin/boxes/any-id"],
  ])("%s %s returns 401 and changes nothing", async (method, url) => {
    const box = await makeBox("PENDING");

    const req = request(app)[method.toLowerCase() as "get" | "patch" | "delete"](url.replace("any-id", box.id));
    const res = await (method === "PATCH" ? req.send({ status: "APPROVED" }) : req);

    expect(res.status).toBe(401);
    expect(await prisma.box.findUniqueOrThrow({ where: { id: box.id } })).toMatchObject({ status: "PENDING" });
    expect(bannerExists(box.bannerPath)).toBe(true);
  });
});

describe("GET /api/v1/admin/boxes", () => {
  it("lists boxes of every status, newest first, with moderation fields", async () => {
    const old = await makeBox("APPROVED", { createdAt: new Date("2026-01-01T00:00:00Z") });
    const pending = await makeBox("PENDING", { createdAt: new Date("2026-03-01T00:00:00Z") });
    const rejected = await makeBox("REJECTED", { createdAt: new Date("2026-02-01T00:00:00Z") });

    const res = await agent.get("/api/v1/admin/boxes");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      page: 1,
      pageSize: 24,
      total: 3,
      counts: { PENDING: 1, APPROVED: 1, REJECTED: 1 },
    });
    expect(res.body.items.map((b: { id: string }) => b.id)).toEqual([pending.id, rejected.id, old.id]);
    expect(res.body.items[0]).toEqual({
      id: pending.id,
      name: pending.name,
      slug: pending.slug,
      tagline: null,
      description: null,
      accentColor: null,
      highlights: [],
      ctaLabel: null,
      bannerUrl: `/uploads/${pending.bannerPath}`,
      clickCount: 0,
      websiteUrl: pending.websiteUrl,
      status: "PENDING",
      createdAt: "2026-03-01T00:00:00.000Z",
    });
  });

  it("filters by status", async () => {
    const pending = await makeBox("PENDING");
    await makeBox("APPROVED");
    await makeBox("REJECTED");

    const res = await agent.get("/api/v1/admin/boxes").query({ status: "PENDING" });

    expect(res.body.total).toBe(1);
    expect(res.body.items).toEqual([expect.objectContaining({ id: pending.id, status: "PENDING" })]);
    // Counts ignore the status filter, so every tab keeps its size.
    expect(res.body.counts).toEqual({ PENDING: 1, APPROVED: 1, REJECTED: 1 });
  });

  it("searches name or link, case-insensitive, with counts for the same search", async () => {
    const byName = await makeBox("PENDING", { file: false });
    await prisma.box.update({ where: { id: byName.id }, data: { name: "Frameforge" } });
    const byLink = await makeBox("APPROVED", { file: false });
    await prisma.box.update({ where: { id: byLink.id }, data: { websiteUrl: "https://frameforge.ai" } });
    await makeBox("PENDING", { file: false });

    const res = await agent.get("/api/v1/admin/boxes").query({ q: "FRAMEFORGE" });

    expect(res.body.total).toBe(2);
    expect(res.body.items.map((b: { id: string }) => b.id).sort()).toEqual([byName.id, byLink.id].sort());
    expect(res.body.counts).toEqual({ PENDING: 1, APPROVED: 1, REJECTED: 0 });

    const pendingOnly = await agent.get("/api/v1/admin/boxes").query({ q: "frameforge", status: "PENDING" });
    expect(pendingOnly.body.items.map((b: { id: string }) => b.id)).toEqual([byName.id]);
  });

  it("matches % and _ literally in a search", async () => {
    await makeBox("PENDING", { file: false });

    const res = await agent.get("/api/v1/admin/boxes").query({ q: "%" });

    expect(res.body.total).toBe(0);
    expect(res.body.counts).toEqual({ PENDING: 0, APPROVED: 0, REJECTED: 0 });
  });

  it("paginates", async () => {
    for (let i = 0; i < 3; i++) await makeBox("PENDING", { file: false });

    const res = await agent.get("/api/v1/admin/boxes").query({ page: 2, pageSize: 2 });

    expect(res.body).toMatchObject({ page: 2, pageSize: 2, total: 3 });
    expect(res.body.items).toHaveLength(1);
  });

  it.each([{ status: "pending" }, { page: "0" }, { pageSize: "51" }, { q: "x".repeat(101) }])(
    "returns 400 for %o",
    async (query) => {
      const res = await agent.get("/api/v1/admin/boxes").query(query);

      expect(res.status).toBe(400);
      expect(res.body.message).toBe("Validation failed");
    },
  );
});

describe("PATCH /api/v1/admin/boxes/:id", () => {
  it("approves a pending box, which then shows in the public list", async () => {
    const box = await makeBox("PENDING");

    const res = await agent.patch(`/api/v1/admin/boxes/${box.id}`).send({ status: "APPROVED" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: box.id, status: "APPROVED" });
    const publicList = await request(app).get("/api/v1/boxes");
    expect(publicList.body.items.map((b: { id: string }) => b.id)).toEqual([box.id]);
  });

  it("rejects an approved box, which then leaves the public list", async () => {
    const box = await makeBox("APPROVED");

    const res = await agent.patch(`/api/v1/admin/boxes/${box.id}`).send({ status: "REJECTED" });

    expect(res.body.status).toBe("REJECTED");
    expect((await request(app).get("/api/v1/boxes")).body.total).toBe(0);
  });

  it("edits name and link but keeps the slug and click count", async () => {
    const box = await makeBox("APPROVED");
    await prisma.box.update({ where: { id: box.id }, data: { clickCount: 12 } });

    const res = await agent
      .patch(`/api/v1/admin/boxes/${box.id}`)
      .send({ name: "  New Name ", websiteUrl: "https://new.example.com/" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name: "New Name",
      websiteUrl: "https://new.example.com/",
      slug: box.slug,
      clickCount: 12,
      status: "APPROVED",
    });
  });

  it("sets and clears the tagline and description", async () => {
    const box = await makeBox("APPROVED");

    const set = await agent
      .patch(`/api/v1/admin/boxes/${box.id}`)
      .send({ tagline: " Fast AI clips ", description: "Turns a prompt into a video." });
    expect(set.status).toBe(200);
    expect(set.body).toMatchObject({ tagline: "Fast AI clips", description: "Turns a prompt into a video." });

    const cleared = await agent.patch(`/api/v1/admin/boxes/${box.id}`).send({ tagline: null, description: "" });
    expect(cleared.status).toBe(200);
    expect(cleared.body).toMatchObject({ tagline: null, description: null });
  });

  it("sets and clears the card style", async () => {
    const box = await makeBox("APPROVED");

    const set = await agent
      .patch(`/api/v1/admin/boxes/${box.id}`)
      .send({ accentColor: "rose", highlights: ["Free trial"], ctaLabel: "Try it" });
    expect(set.status).toBe(200);
    expect(set.body).toMatchObject({ accentColor: "rose", highlights: ["Free trial"], ctaLabel: "Try it" });

    const cleared = await agent
      .patch(`/api/v1/admin/boxes/${box.id}`)
      .send({ accentColor: "", highlights: [], ctaLabel: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body).toMatchObject({ accentColor: null, highlights: [], ctaLabel: null });
  });

  it.each([
    [{}],
    [{ status: "DELETED" }],
    [{ name: "" }],
    [{ websiteUrl: "javascript:alert(1)" }],
    [{ clickCount: 1000 }],
  ])("returns 400 for %o and changes nothing", async (body) => {
    const box = await makeBox("PENDING");

    const res = await agent.patch(`/api/v1/admin/boxes/${box.id}`).send(body);

    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Validation failed");
    expect(await prisma.box.findUniqueOrThrow({ where: { id: box.id } })).toMatchObject({
      name: box.name,
      status: "PENDING",
      clickCount: 0,
    });
  });

  it("returns 404 for an unknown box", async () => {
    const res = await agent.patch("/api/v1/admin/boxes/does-not-exist").send({ status: "APPROVED" });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Box not found" });
  });
});

describe("DELETE /api/v1/admin/boxes/:id", () => {
  it("deletes the box, its clicks and its banner file", async () => {
    const box = await makeBox("APPROVED");
    await prisma.click.create({ data: { boxId: box.id, ipHash: "hash" } });
    const other = await makeBox("APPROVED");

    const res = await agent.delete(`/api/v1/admin/boxes/${box.id}`);

    expect(res.status).toBe(204);
    expect(await prisma.box.findUnique({ where: { id: box.id } })).toBeNull();
    expect(await prisma.click.count({ where: { boxId: box.id } })).toBe(0);
    expect(bannerExists(box.bannerPath)).toBe(false);
    // Other boxes and their banners are untouched.
    expect(await prisma.box.findUnique({ where: { id: other.id } })).not.toBeNull();
    expect(bannerExists(other.bannerPath)).toBe(true);
  });

  it("still deletes the box when its banner file is already gone", async () => {
    const box = await makeBox("REJECTED", { file: false });

    expect((await agent.delete(`/api/v1/admin/boxes/${box.id}`)).status).toBe(204);
    expect(await prisma.box.count()).toBe(0);
  });

  it("keeps a banner file that another box still uses", async () => {
    const box = await makeBox("PENDING");
    const twin = await prisma.box.create({
      data: { name: "Twin", slug: "twin", websiteUrl: "https://twin.example.com", bannerPath: box.bannerPath },
    });

    expect((await agent.delete(`/api/v1/admin/boxes/${box.id}`)).status).toBe(204);
    expect(bannerExists(twin.bannerPath)).toBe(true);
  });

  it("returns 404 for an unknown box, including a second delete", async () => {
    const box = await makeBox("PENDING");
    await agent.delete(`/api/v1/admin/boxes/${box.id}`).expect(204);

    const res = await agent.delete(`/api/v1/admin/boxes/${box.id}`);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Box not found" });
  });
});

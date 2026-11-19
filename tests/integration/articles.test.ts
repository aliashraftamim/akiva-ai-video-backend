import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app/app.js";
import { prisma } from "../../src/app/core/lib/prisma.js";
import { seedAdmin } from "../../src/app/modules/admin/admin.service.js";
import { DEFAULT_PAGE_SIZE } from "../../src/app/modules/article/dto/article.dto.js";

const email = "admin@apvid.test";
const password = "correct-password-123";

// Separate IP range from auth.test.ts so the per-IP login limit never interferes.
let ipCounter = 0;
const nextIp = () => `198.51.100.${++ipCounter}`;

/** A supertest agent that carries the admin cookie. */
async function adminAgent() {
  const agent = request.agent(app);
  await agent.post("/api/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ email, password }).expect(200);
  return agent;
}

const base = new Date("2026-01-01T00:00:00Z").getTime();
const day = (n: number) => new Date(base + n * 86_400_000);

const fixture = (title: string, slug: string, publishedDay: number | null) => ({
  title,
  slug,
  content: `# ${title}\n\nBody of ${title}.`,
  excerpt: `About ${title}`,
  sourceUrl: "https://example.com/source",
  publishedAt: publishedDay === null ? null : day(publishedDay),
  createdAt: day(publishedDay ?? 99),
});

const fixtures = [
  fixture("Old Post", "old-post", 1),
  fixture("Middle Post", "middle-post", 2),
  fixture("New Post", "new-post", 3),
  fixture("Secret Draft", "secret-draft", null),
];

const publishedNewestFirst = ["New Post", "Middle Post", "Old Post"];
const titles = (res: request.Response) => (res.body.items as { title: string }[]).map((a) => a.title);

let agent: Awaited<ReturnType<typeof adminAgent>>;

beforeAll(async () => {
  await prisma.admin.deleteMany();
  await seedAdmin(prisma, { email, password });
  agent = await adminAgent();
});

beforeEach(async () => {
  await prisma.article.deleteMany();
  await prisma.article.createMany({ data: fixtures });
});

afterAll(async () => {
  await prisma.article.deleteMany();
  await prisma.admin.deleteMany();
  await prisma.$disconnect();
});

describe("GET /api/v1/articles", () => {
  it("lists published articles only, newest first, as summaries", async () => {
    const res = await request(app).get("/api/v1/articles");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: DEFAULT_PAGE_SIZE, total: 3 });
    expect(titles(res)).toEqual(publishedNewestFirst);
    expect(Object.keys(res.body.items[0]).sort()).toEqual(["excerpt", "id", "publishedAt", "slug", "title"]);
    expect(res.body.items[0].publishedAt).toBe(day(3).toISOString());
  });

  it("paginates without overlap", async () => {
    const pages = await Promise.all(
      [1, 2].map((page) => request(app).get("/api/v1/articles").query({ page, pageSize: 2 })),
    );

    expect(pages.map((p) => p.body.total)).toEqual([3, 3]);
    expect(pages.flatMap(titles)).toEqual(publishedNewestFirst);
  });

  it.each([[{ page: "0" }], [{ pageSize: "51" }], [{ page: "abc" }]])("returns 400 for %o", async (query) => {
    const res = await request(app).get("/api/v1/articles").query(query);

    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Validation failed");
  });
});

describe("GET /api/v1/articles/:slug", () => {
  it("returns a published article with its content", async () => {
    const res = await request(app).get("/api/v1/articles/new-post");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      title: "New Post",
      slug: "new-post",
      content: "# New Post\n\nBody of New Post.",
      excerpt: "About New Post",
      sourceUrl: "https://example.com/source",
      publishedAt: day(3).toISOString(),
    });
  });

  it("returns 404 for a draft", async () => {
    const res = await request(app).get("/api/v1/articles/secret-draft");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Article not found" });
  });

  it("returns 404 for an unknown slug", async () => {
    expect((await request(app).get("/api/v1/articles/nope")).status).toBe(404);
  });
});

describe("/api/v1/admin/articles without the admin cookie", () => {
  it.each([
    ["GET", () => request(app).get("/api/v1/admin/articles")],
    ["POST", () => request(app).post("/api/v1/admin/articles").send({ title: "t", content: "c" })],
    ["PATCH", () => request(app).patch("/api/v1/admin/articles/x").send({ title: "t" })],
    ["DELETE", () => request(app).delete("/api/v1/admin/articles/x")],
  ])("%s returns 401", async (_method, call) => {
    expect((await call()).status).toBe(401);
  });

  it("does not create anything", async () => {
    await request(app).post("/api/v1/admin/articles").send({ title: "Sneaky", content: "c", published: true });

    expect(await prisma.article.count({ where: { title: "Sneaky" } })).toBe(0);
  });
});

describe("GET /api/v1/admin/articles", () => {
  it("lists every article, drafts included, newest first, with content", async () => {
    const res = await agent.get("/api/v1/admin/articles");

    expect(res.status).toBe(200);
    expect(titles(res)).toEqual(["Secret Draft", ...publishedNewestFirst]);
    expect(res.body.items[0]).toMatchObject({ publishedAt: null, content: expect.any(String) });
  });
});

describe("POST /api/v1/admin/articles", () => {
  it("creates a draft by default, hidden from the public", async () => {
    const res = await agent.post("/api/v1/admin/articles").send({ title: "Fresh Idea", content: "Hello" });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      title: "Fresh Idea",
      slug: "fresh-idea",
      content: "Hello",
      excerpt: null,
      sourceUrl: null,
      publishedAt: null,
    });
    expect((await request(app).get("/api/v1/articles/fresh-idea")).status).toBe(404);
    expect(titles(await request(app).get("/api/v1/articles"))).not.toContain("Fresh Idea");
  });

  it("publishes right away when published is true", async () => {
    const before = Date.now();
    const res = await agent.post("/api/v1/admin/articles").send({
      title: "Live Now",
      content: "Hi",
      excerpt: "Short",
      sourceUrl: "https://example.com/x",
      published: true,
    });

    expect(res.status).toBe(201);
    expect(new Date(res.body.publishedAt).getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect((await request(app).get("/api/v1/articles/live-now")).body).toMatchObject({
      excerpt: "Short",
      sourceUrl: "https://example.com/x",
    });
    expect(titles(await request(app).get("/api/v1/articles"))[0]).toBe("Live Now");
  });

  it("gives a colliding slug a suffix", async () => {
    const first = await agent.post("/api/v1/admin/articles").send({ title: "New Post!", content: "Again" });
    const second = await agent.post("/api/v1/admin/articles").send({ title: "new   post", content: "Again" });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body.slug).toMatch(/^new-post-[0-9a-f]{6}$/);
    expect(second.body.slug).toMatch(/^new-post-[0-9a-f]{6}$/);
    expect(second.body.slug).not.toBe(first.body.slug);
  });

  it("falls back to 'article' for a title without Latin characters", async () => {
    const res = await agent.post("/api/v1/admin/articles").send({ title: "এআই ভিডিও", content: "বাংলা" });

    expect(res.status).toBe(201);
    expect(res.body.slug).toBe("article");
    expect(res.body.title).toBe("এআই ভিডিও");
  });

  it("returns 400 with field errors for invalid input and saves nothing", async () => {
    const res = await agent
      .post("/api/v1/admin/articles")
      .send({ title: " ", content: "", sourceUrl: "javascript:alert(1)" });

    expect(res.status).toBe(400);
    expect(Object.keys(res.body.errors.fieldErrors).sort()).toEqual(["content", "sourceUrl", "title"]);
    expect(await prisma.article.count()).toBe(fixtures.length);
  });

  it("returns 400 for a slug or publishedAt sent by the client", async () => {
    const res = await agent
      .post("/api/v1/admin/articles")
      .send({ title: "t", content: "c", slug: "custom", publishedAt: "2020-01-01" });

    expect(res.status).toBe(400);
  });
});

describe("PATCH /api/v1/admin/articles/:id", () => {
  const idOf = async (slug: string) => (await prisma.article.findUniqueOrThrow({ where: { slug } })).id;

  it("edits fields and keeps the slug", async () => {
    const res = await agent
      .patch(`/api/v1/admin/articles/${await idOf("old-post")}`)
      .send({ title: "Renamed Post", content: "New body", excerpt: "", sourceUrl: "" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      title: "Renamed Post",
      slug: "old-post",
      content: "New body",
      excerpt: null,
      sourceUrl: null,
      publishedAt: day(1).toISOString(),
    });
  });

  it("publishes a draft so it becomes public", async () => {
    const res = await agent.patch(`/api/v1/admin/articles/${await idOf("secret-draft")}`).send({ published: true });

    expect(res.status).toBe(200);
    expect(res.body.publishedAt).not.toBeNull();
    expect((await request(app).get("/api/v1/articles/secret-draft")).status).toBe(200);
  });

  it("keeps the original date when publishing an already published article", async () => {
    const res = await agent.patch(`/api/v1/admin/articles/${await idOf("middle-post")}`).send({ published: true });

    expect(res.body.publishedAt).toBe(day(2).toISOString());
  });

  it("unpublishes an article so it disappears from the public API", async () => {
    const res = await agent.patch(`/api/v1/admin/articles/${await idOf("new-post")}`).send({ published: false });

    expect(res.status).toBe(200);
    expect(res.body.publishedAt).toBeNull();
    expect((await request(app).get("/api/v1/articles/new-post")).status).toBe(404);
    expect(titles(await request(app).get("/api/v1/articles"))).toEqual(["Middle Post", "Old Post"]);
  });

  it("returns 400 for an empty body", async () => {
    expect((await agent.patch(`/api/v1/admin/articles/${await idOf("old-post")}`).send({})).status).toBe(400);
  });

  it("returns 400 for an invalid field", async () => {
    const res = await agent
      .patch(`/api/v1/admin/articles/${await idOf("old-post")}`)
      .send({ sourceUrl: "ftp://x.com" });

    expect(res.status).toBe(400);
    expect(res.body.errors.fieldErrors.sourceUrl).toBeDefined();
  });

  it.each([[{ title: "x" }], [{ published: true }]])("returns 404 for an unknown id with %o", async (body) => {
    const res = await agent.patch("/api/v1/admin/articles/does-not-exist").send(body);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Article not found" });
  });
});

describe("DELETE /api/v1/admin/articles/:id", () => {
  it("deletes the article", async () => {
    const { id } = await prisma.article.findUniqueOrThrow({ where: { slug: "new-post" } });

    const res = await agent.delete(`/api/v1/admin/articles/${id}`);

    expect(res.status).toBe(204);
    expect(await prisma.article.findUnique({ where: { id } })).toBeNull();
    expect((await request(app).get("/api/v1/articles/new-post")).status).toBe(404);
  });

  it("returns 404 for an unknown id", async () => {
    expect((await agent.delete("/api/v1/admin/articles/does-not-exist")).status).toBe(404);
  });
});

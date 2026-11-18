import { describe, expect, it } from "vitest";
import {
  ARTICLE_TITLE_MAX,
  DEFAULT_PAGE_SIZE,
  createArticleSchema,
  listArticlesQuerySchema,
  updateArticleSchema,
} from "./article.dto.js";

describe("createArticleSchema", () => {
  it("trims fields and stores blank optional fields as null", () => {
    expect(
      createArticleSchema.parse({
        title: "  Hello  ",
        content: "\n# Body\n\n",
        excerpt: "   ",
        sourceUrl: "",
        published: true,
      }),
    ).toEqual({ title: "Hello", content: "# Body", excerpt: null, sourceUrl: null, published: true });
  });

  it("accepts an http(s) source link", () => {
    expect(createArticleSchema.parse({ title: "t", content: "c", sourceUrl: "https://example.com/a" }).sourceUrl).toBe(
      "https://example.com/a",
    );
  });

  it.each([
    ["missing title", { content: "c" }, "title"],
    ["blank title", { title: "  ", content: "c" }, "title"],
    ["long title", { title: "x".repeat(ARTICLE_TITLE_MAX + 1), content: "c" }, "title"],
    ["blank content", { title: "t", content: " \n " }, "content"],
    ["javascript: link", { title: "t", content: "c", sourceUrl: "javascript:alert(1)" }, "sourceUrl"],
    ["ftp link", { title: "t", content: "c", sourceUrl: "ftp://example.com" }, "sourceUrl"],
    ["host without domain", { title: "t", content: "c", sourceUrl: "https://localhost" }, "sourceUrl"],
    ["non-boolean published", { title: "t", content: "c", published: "yes" }, "published"],
  ])("rejects %s", (_name, body, field) => {
    const result = createArticleSchema.safeParse(body);
    expect(result.success).toBe(false);
    expect(result.error!.issues.map((issue) => issue.path[0])).toContain(field);
  });

  it("rejects unknown keys such as slug", () => {
    expect(createArticleSchema.safeParse({ title: "t", content: "c", slug: "mine" }).success).toBe(false);
  });
});

describe("updateArticleSchema", () => {
  it("accepts a single field", () => {
    expect(updateArticleSchema.parse({ published: false })).toEqual({ published: false });
  });

  it("accepts clearing the excerpt", () => {
    expect(updateArticleSchema.parse({ excerpt: "" })).toEqual({ excerpt: null });
  });

  it("rejects an empty body", () => {
    expect(updateArticleSchema.safeParse({}).success).toBe(false);
  });

  it("still validates fields that are sent", () => {
    expect(updateArticleSchema.safeParse({ title: "" }).success).toBe(false);
  });
});

describe("listArticlesQuerySchema", () => {
  it("defaults page and pageSize", () => {
    expect(listArticlesQuerySchema.parse({})).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE });
  });

  it("rejects a page size over 50", () => {
    expect(listArticlesQuerySchema.safeParse({ pageSize: "51" }).success).toBe(false);
  });
});

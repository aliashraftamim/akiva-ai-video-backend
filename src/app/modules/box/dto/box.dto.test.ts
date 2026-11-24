import { describe, expect, it } from "vitest";
import {
  BOX_DESCRIPTION_MAX,
  BOX_NAME_MAX,
  BOX_TAGLINE_MAX,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  listAdminBoxesQuerySchema,
  listBoxesQuerySchema,
  submitBoxSchema,
  updateBoxSchema,
} from "./box.dto.js";

describe("updateBoxSchema", () => {
  it.each([
    [{ status: "APPROVED" }, { status: "APPROVED" }],
    [{ name: "  Renamed " }, { name: "Renamed" }],
    [{ websiteUrl: " https://example.com/new " }, { websiteUrl: "https://example.com/new" }],
    [
      { status: "REJECTED", name: "A", websiteUrl: "http://example.com" },
      { status: "REJECTED", name: "A", websiteUrl: "http://example.com" },
    ],
  ])("accepts %o", (body, expected) => {
    expect(updateBoxSchema.parse(body)).toEqual(expected);
  });

  it.each([
    [{}],
    [{ status: "approved" }],
    [{ status: "DELETED" }],
    [{ name: "   " }],
    [{ name: "x".repeat(BOX_NAME_MAX + 1) }],
    [{ websiteUrl: "javascript:alert(1)" }],
    [{ websiteUrl: "example.com" }],
    [{ clickCount: 999 }],
    [{ status: "APPROVED", slug: "taken" }],
    [{ tagline: "x".repeat(BOX_TAGLINE_MAX + 1) }],
    [{ description: 42 }],
  ])("rejects %o", (body) => {
    expect(updateBoxSchema.safeParse(body).success).toBe(false);
  });

  it.each([
    [{ tagline: "  Make   videos\nfast " }, { tagline: "Make videos fast" }],
    [{ tagline: "" }, { tagline: null }],
    [{ description: null }, { description: null }],
    [{ description: "   " }, { description: null }],
  ])("normalizes or clears %o", (body, expected) => {
    expect(updateBoxSchema.parse(body)).toEqual(expected);
  });
});

describe("listAdminBoxesQuerySchema", () => {
  it("lists every status by default", () => {
    expect(listAdminBoxesQuerySchema.parse({})).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE });
  });

  it("filters by a status", () => {
    expect(listAdminBoxesQuerySchema.parse({ status: "PENDING", page: "2" })).toMatchObject({
      status: "PENDING",
      page: 2,
    });
  });

  it("trims the search and drops a blank one", () => {
    expect(listAdminBoxesQuerySchema.parse({ q: "  alpha " }).q).toBe("alpha");
    expect(listAdminBoxesQuerySchema.parse({ q: "   " }).q).toBeUndefined();
  });

  it.each([{ status: "pending" }, { status: "ALL" }, { pageSize: String(MAX_PAGE_SIZE + 1) }, { q: "x".repeat(101) }])(
    "rejects %o",
    (query) => {
      expect(listAdminBoxesQuerySchema.safeParse(query).success).toBe(false);
    },
  );
});

describe("submitBoxSchema", () => {
  it("accepts a valid submission and trims the fields", () => {
    expect(submitBoxSchema.parse({ name: "  Frameforge ", websiteUrl: " https://frameforge.ai/x?a=1 " })).toEqual({
      name: "Frameforge",
      websiteUrl: "https://frameforge.ai/x?a=1",
    });
  });

  it("accepts plain http links", () => {
    expect(submitBoxSchema.safeParse({ name: "A", websiteUrl: "http://example.com" }).success).toBe(true);
  });

  it.each([
    ["ftp://example.com"],
    ["javascript:alert(1)"],
    ["data:text/html,hi"],
    ["example.com"],
    ["https://localhost"],
    ["https://"],
    [`https://example.com/${"a".repeat(2048)}`],
  ])("rejects the link %s", (websiteUrl) => {
    const result = submitBoxSchema.safeParse({ name: "A", websiteUrl });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["websiteUrl"]);
  });

  it.each([[""], ["   "], ["x".repeat(BOX_NAME_MAX + 1)]])("rejects the name %j", (name) => {
    expect(submitBoxSchema.safeParse({ name, websiteUrl: "https://example.com" }).success).toBe(false);
  });

  it("accepts an optional tagline and description, blank meaning none", () => {
    expect(
      submitBoxSchema.parse({
        name: "A",
        websiteUrl: "https://example.com",
        tagline: " Cinematic AI video ",
        description: "",
      }),
    ).toEqual({ name: "A", websiteUrl: "https://example.com", tagline: "Cinematic AI video", description: null });
  });

  it.each([
    ["tagline", "x".repeat(BOX_TAGLINE_MAX + 1)],
    ["description", "x".repeat(BOX_DESCRIPTION_MAX + 1)],
  ])("rejects a %s over the limit", (field, value) => {
    const result = submitBoxSchema.safeParse({ name: "A", websiteUrl: "https://example.com", [field]: value });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual([field]);
  });

  it("accepts the card style; one highlight may come as a plain string", () => {
    const base = { name: "A", websiteUrl: "https://example.com" };
    expect(submitBoxSchema.parse({ ...base, accentColor: "violet", highlights: "4K", ctaLabel: "Go" })).toMatchObject({
      accentColor: "violet",
      highlights: ["4K"],
      ctaLabel: "Go",
    });
    expect(submitBoxSchema.parse({ ...base, accentColor: "", highlights: ["  ", ""] })).toMatchObject({
      accentColor: null,
      highlights: [],
    });
  });
});

describe("listBoxesQuerySchema", () => {
  it("applies defaults for an empty query", () => {
    expect(listBoxesQuerySchema.parse({})).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE, q: undefined });
  });

  it("coerces numeric strings and trims the search", () => {
    expect(listBoxesQuerySchema.parse({ page: "3", pageSize: "10", q: "  sora " })).toEqual({
      page: 3,
      pageSize: 10,
      q: "sora",
    });
  });

  it("treats a blank search as no filter", () => {
    expect(listBoxesQuerySchema.parse({ q: "   " }).q).toBeUndefined();
  });

  it.each([
    { page: "0" },
    { page: "-1" },
    { page: "1.5" },
    { page: "abc" },
    { pageSize: "0" },
    { pageSize: String(MAX_PAGE_SIZE + 1) },
    { q: "x".repeat(101) },
    { q: ["a", "b"] },
  ])("rejects %o", (query) => {
    expect(listBoxesQuerySchema.safeParse(query).success).toBe(false);
  });
});

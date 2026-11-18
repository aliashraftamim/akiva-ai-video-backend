import { describe, expect, it } from "vitest";
import { BOX_NAME_MAX, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, listBoxesQuerySchema, submitBoxSchema } from "./box.dto.js";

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

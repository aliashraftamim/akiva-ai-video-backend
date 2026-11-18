import { describe, expect, it, vi } from "vitest";
import { Prisma } from "../../../generated/prisma/client.js";
import { createWithUniqueSlug, slugCandidate, slugify } from "./slug.js";

const uniqueViolation = () =>
  new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" });

describe("slugify", () => {
  it.each([
    ["Sora 2: What's New?", "sora-2-what-s-new"],
    ["  Crème brûlée  ", "creme-brulee"],
    ["---A---B---", "a-b"],
  ])("%j → %j", (input, expected) => {
    expect(slugify(input, "x")).toBe(expected);
  });

  it("falls back when nothing Latin is left", () => {
    expect(slugify("ভিডিও", "article")).toBe("article");
  });

  it("cuts to the max length without a trailing hyphen", () => {
    expect(slugify("abc def", "x", 4)).toBe("abc");
  });
});

describe("slugCandidate", () => {
  it("adds a 6-hex suffix after the first attempt", () => {
    expect(slugCandidate("post", 0)).toBe("post");
    expect(slugCandidate("post", 1)).toMatch(/^post-[0-9a-f]{6}$/);
  });
});

describe("createWithUniqueSlug", () => {
  it("retries with a suffixed slug while the slug is taken", async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(uniqueViolation())
      .mockImplementation(async (slug: string) => slug);

    const slug = await createWithUniqueSlug("post", create);

    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0]![0]).toBe("post");
    expect(slug).toMatch(/^post-[0-9a-f]{6}$/);
  });

  it("rethrows other errors without retrying", async () => {
    const create = vi.fn().mockRejectedValue(new Error("db down"));

    await expect(createWithUniqueSlug("post", create)).rejects.toThrow("db down");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("gives up after the max attempts", async () => {
    const create = vi.fn().mockRejectedValue(uniqueViolation());

    await expect(createWithUniqueSlug("post", create, 3)).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect(create).toHaveBeenCalledTimes(3);
  });
});

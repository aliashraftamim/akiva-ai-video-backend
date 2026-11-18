import { describe, expect, it } from "vitest";
import { CLICK_DAYS, fillDays, startOfUtcDay } from "./stats.service.js";

describe("startOfUtcDay", () => {
  it("returns midnight UTC of the same day", () => {
    expect(startOfUtcDay(new Date("2026-03-05T23:59:59.999Z")).toISOString()).toBe("2026-03-05T00:00:00.000Z");
  });
});

describe("fillDays", () => {
  const now = new Date("2026-03-05T10:00:00Z");

  it("returns CLICK_DAYS days, oldest first, ending today", () => {
    const days = fillDays(new Map(), now);

    expect(days).toHaveLength(CLICK_DAYS);
    expect(days[0]?.date).toBe("2026-02-04");
    expect(days.at(-1)?.date).toBe("2026-03-05");
    expect(days.every((day) => day.count === 0)).toBe(true);
  });

  it("puts counts on their day and zero-fills the rest", () => {
    const days = fillDays(
      new Map([
        ["2026-03-04", 3],
        ["2026-02-28", 1],
        ["2026-01-01", 99], // outside the window: ignored
      ]),
      now,
      7,
    );

    expect(days).toEqual([
      { date: "2026-02-27", count: 0 },
      { date: "2026-02-28", count: 1 },
      { date: "2026-03-01", count: 0 },
      { date: "2026-03-02", count: 0 },
      { date: "2026-03-03", count: 0 },
      { date: "2026-03-04", count: 3 },
      { date: "2026-03-05", count: 0 },
    ]);
  });

  it("has consecutive days across a month end", () => {
    const dates = fillDays(new Map(), new Date("2026-03-01T00:00:00Z"), 3).map((day) => day.date);

    expect(dates).toEqual(["2026-02-27", "2026-02-28", "2026-03-01"]);
  });
});

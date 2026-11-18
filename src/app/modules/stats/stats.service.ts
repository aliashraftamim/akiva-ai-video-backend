import { prisma } from "../../core/lib/prisma.js";
import { toPublicBox, type PublicBox } from "../box/box.service.js";

/** How many boxes `topBoxes` returns. */
export const TOP_BOXES_LIMIT = 10;
/** Days in `clicksPerDay`, today (UTC) included. */
export const CLICK_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface DailyClicks {
  /** UTC calendar day, YYYY-MM-DD. */
  date: string;
  count: number;
}

export interface AdminStats {
  totals: { boxes: number; approved: number; pending: number; articles: number; clicks: number };
  topBoxes: PublicBox[];
  clicksPerDay: DailyClicks[];
}

/** Midnight UTC of the day `date` falls on. */
export const startOfUtcDay = (date: Date) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

export const toIsoDay = (date: Date) => date.toISOString().slice(0, 10);

/**
 * One entry per UTC day from `days - 1` days before `now` through `now`'s day, oldest first.
 * Days missing from `counts` get 0.
 */
export function fillDays(counts: ReadonlyMap<string, number>, now: Date, days = CLICK_DAYS): DailyClicks[] {
  const start = startOfUtcDay(now).getTime() - (days - 1) * DAY_MS;
  return Array.from({ length: days }, (_, index) => {
    const date = toIsoDay(new Date(start + index * DAY_MS));
    return { date, count: counts.get(date) ?? 0 };
  });
}

/**
 * Dashboard numbers. `totals.clicks` is the sum of approved boxes' verified click counts, the
 * same total the ranking shows; `clicksPerDay` counts `Click` rows by UTC day.
 */
export async function getAdminStats(now = new Date()): Promise<AdminStats> {
  const from = new Date(startOfUtcDay(now).getTime() - (CLICK_DAYS - 1) * DAY_MS);
  const to = new Date(startOfUtcDay(now).getTime() + DAY_MS);

  const [boxes, byStatus, articles, clickSum, topRows, dailyRows] = await prisma.$transaction([
    prisma.box.count(),
    prisma.box.groupBy({ by: ["status"], orderBy: { status: "asc" }, _count: { _all: true } }),
    prisma.article.count(),
    prisma.box.aggregate({ where: { status: "APPROVED" }, _sum: { clickCount: true } }),
    prisma.box.findMany({
      where: { status: "APPROVED" },
      orderBy: [{ clickCount: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      take: TOP_BOXES_LIMIT,
      select: { id: true, name: true, slug: true, bannerPath: true, clickCount: true },
    }),
    // Prisma stores DateTime as UTC `timestamp(3)`, so to_char gives the UTC day directly.
    prisma.$queryRaw<{ day: string; count: number }[]>`
      SELECT to_char("createdAt", 'YYYY-MM-DD') AS day, count(*)::int AS count
      FROM clicks
      WHERE "createdAt" >= ${from} AND "createdAt" < ${to}
      GROUP BY day`,
  ]);

  const countFor = (status: string) => {
    const row = byStatus.find((entry) => entry.status === status);
    return typeof row?._count === "object" ? (row._count._all ?? 0) : 0;
  };

  return {
    totals: {
      boxes,
      approved: countFor("APPROVED"),
      pending: countFor("PENDING"),
      articles,
      clicks: clickSum._sum.clickCount ?? 0,
    },
    topBoxes: topRows.map(toPublicBox),
    clicksPerDay: fillDays(new Map(dailyRows.map((row) => [row.day, row.count])), now),
  };
}

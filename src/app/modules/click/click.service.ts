import { createHmac } from "node:crypto";
import { env } from "../../config/env.js";
import { prisma } from "../../core/lib/prisma.js";
import { HttpError } from "../../core/middlewares/error-handler.js";

/** A repeat click from the same IP on the same box inside this window is not counted. */
export const CLICK_DEDUPE_MS = 24 * 60 * 60 * 1000;
/** Stored user agents are cut to this length. */
export const USER_AGENT_MAX = 255;

/**
 * Crawlers, link-preview fetchers, headless browsers and HTTP libraries. They still get the
 * redirect, but their requests never count (ADR-0004).
 */
const BOT_UA =
  /bot|crawl|spider|slurp|scrape|fetch|preview|monitor|lighthouse|headless|phantomjs|selenium|puppeteer|playwright|facebookexternalhit|embedly|quora link|whatsapp|telegram|discord|skype|curl|wget|python|java\/|go-http|okhttp|axios|node-fetch|undici|libwww|httpclient|postman|insomnia/i;

/** True for a known bot, and for a missing or blank user agent (real browsers always send one). */
export const isBotUserAgent = (userAgent: string | undefined): boolean => !userAgent?.trim() || BOT_UA.test(userAgent);

/** HMAC-SHA256 of the client IP with the env salt; the raw IP is never stored. */
export const hashIp = (ip: string, salt: string = env.CLICK_IP_SALT): string =>
  createHmac("sha256", salt).update(ip).digest("hex");

/**
 * Website URL of an approved box, for the redirect. Pending, rejected and unknown boxes
 * are a 404, so a hidden submission's link cannot be discovered through this route.
 */
export async function findClickTarget(id: string): Promise<string> {
  const box = await prisma.box.findFirst({ where: { id, status: "APPROVED" }, select: { websiteUrl: true } });
  if (!box) throw new HttpError(404, "Box not found");
  return box.websiteUrl;
}

/**
 * Counts a verified click: inserts a Click row and increments Box.clickCount, unless this
 * IP hash already clicked this box in the last 24 hours. An advisory lock on (box, ipHash)
 * makes two simultaneous requests from one IP count once. Returns whether it was counted.
 */
export async function recordClick(input: {
  boxId: string;
  ip: string;
  userAgent?: string;
  now?: Date;
}): Promise<boolean> {
  const ipHash = hashIp(input.ip);
  const now = input.now ?? new Date();
  const userAgent = input.userAgent?.slice(0, USER_AGENT_MAX) || null;

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${input.boxId}:${ipHash}`}, 0))`;

    const recent = await tx.click.findFirst({
      where: { boxId: input.boxId, ipHash, createdAt: { gt: new Date(now.getTime() - CLICK_DEDUPE_MS) } },
      select: { id: true },
    });
    if (recent) return false;

    await tx.click.create({ data: { boxId: input.boxId, ipHash, userAgent, createdAt: now } });
    await tx.box.update({ where: { id: input.boxId }, data: { clickCount: { increment: 1 } } });
    return true;
  });
}

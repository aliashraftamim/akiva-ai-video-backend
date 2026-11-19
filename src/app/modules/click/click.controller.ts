import type { RequestHandler } from "express";
import { findClickTarget, isBotUserAgent, recordClick } from "./click.service.js";

/**
 * GET /api/v1/go/:id: counts a verified click (ADR-0004) and redirects (302) to the box website.
 * Bots and HEAD requests (link checkers, prefetchers) are redirected without being counted.
 * A counting failure is logged but never blocks the visitor's redirect.
 */
export const goToBox: RequestHandler<{ id: string }> = async (req, res) => {
  const websiteUrl = await findClickTarget(req.params.id);
  const userAgent = req.get("user-agent");

  if (req.method === "GET" && req.ip && !isBotUserAgent(userAgent)) {
    try {
      await recordClick({ boxId: req.params.id, ip: req.ip, userAgent });
    } catch (error) {
      console.error(`Could not record click for box ${req.params.id}`, error);
    }
  }

  // Every visit must reach the API again, or a cached redirect would skip the count.
  res.set("Cache-Control", "no-store");
  res.redirect(302, websiteUrl);
};

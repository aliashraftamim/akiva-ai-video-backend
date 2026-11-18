import type { RequestHandler } from "express";
import { getAdminStats } from "./stats.service.js";

export const getStats: RequestHandler = async (_req, res) => {
  res.json(await getAdminStats());
};

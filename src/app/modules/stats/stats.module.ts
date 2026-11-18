import { Router } from "express";
import { getStats } from "./stats.controller.js";

/** Dashboard stats; mounted at /api/admin/stats, so requireAdmin already ran. */
export const adminStatsRouter = Router();

adminStatsRouter.get("/", getStats);

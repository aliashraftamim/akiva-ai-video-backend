import { Router } from "express";
import { requireAdmin } from "./core/middlewares/require-admin.js";
import { adminArticleRouter, articleRouter } from "./modules/article/article.module.js";
import { authRouter } from "./modules/auth/auth.module.js";
import { adminBoxRouter, boxRouter } from "./modules/box/box.module.js";
import { clickRouter } from "./modules/click/click.module.js";
import { adminStatsRouter } from "./modules/stats/stats.module.js";

export const router = Router();

router.get("/health", (_req, res) => {
  res.json({ status: "ok", uptime: process.uptime() });
});

router.use("/auth", authRouter);
router.use("/boxes", boxRouter);
router.use("/go", clickRouter);
router.use("/articles", articleRouter);

// Every /api/v1/admin/* route needs the admin cookie (ADR-0003).
export const adminRouter = Router();
router.use("/admin", requireAdmin, adminRouter);

adminRouter.use("/boxes", adminBoxRouter);
adminRouter.use("/articles", adminArticleRouter);
adminRouter.use("/stats", adminStatsRouter);

import { Router } from "express";
import { requireAdmin } from "./core/middlewares/require-admin.js";
import { authRouter } from "./modules/auth/auth.module.js";
import { boxRouter } from "./modules/box/box.module.js";

export const router = Router();

router.get("/health", (_req, res) => {
  res.json({ status: "ok", uptime: process.uptime() });
});

router.use("/auth", authRouter);
router.use("/boxes", boxRouter);

// Every /api/admin/* route needs the admin cookie (ADR-0003); T8–T10 add routes to this router.
export const adminRouter = Router();
router.use("/admin", requireAdmin, adminRouter);

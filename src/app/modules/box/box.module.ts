import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { uploadBanner } from "../../core/middlewares/upload-banner.js";
import { deleteBoxForAdmin, listBoxes, listBoxesForAdmin, submitBox, updateBoxForAdmin } from "./box.controller.js";

/** Accepted submissions per IP per window before 429 (rejected ones do not count). */
export const SUBMISSIONS_PER_WINDOW = 5;
export const SUBMISSION_WINDOW_MS = 60 * 60 * 1000;

// Runs before multer, so a limited client is refused before its upload is buffered.
const submitLimiter = rateLimit({
  windowMs: SUBMISSION_WINDOW_MS,
  limit: SUBMISSIONS_PER_WINDOW,
  skipFailedRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many submissions. Try again in an hour." },
});

export const boxRouter = Router();

boxRouter.get("/", listBoxes);
boxRouter.post("/", submitLimiter, uploadBanner, submitBox);

/** Moderation routes; mounted at /api/v1/admin/boxes, so requireAdmin already ran. */
export const adminBoxRouter = Router();

adminBoxRouter.get("/", listBoxesForAdmin);
adminBoxRouter.patch("/:id", updateBoxForAdmin);
adminBoxRouter.delete("/:id", deleteBoxForAdmin);

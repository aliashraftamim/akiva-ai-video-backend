import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { login, logout, me } from "../controllers/auth.controller.js";
import { requireAdmin } from "../middlewares/require-admin.js";

/** Failed logins allowed per IP per window before 429 (successful logins do not count). */
export const LOGIN_ATTEMPTS_PER_WINDOW = 5;

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: LOGIN_ATTEMPTS_PER_WINDOW,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many login attempts. Try again in 15 minutes." },
});

export const authRouter = Router();

authRouter.post("/login", loginLimiter, login);
authRouter.post("/logout", logout);
authRouter.get("/me", requireAdmin, me);

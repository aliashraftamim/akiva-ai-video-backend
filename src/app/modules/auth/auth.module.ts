import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { changePassword, forgotPassword, login, logout, me, resetPassword } from "./auth.controller.js";
import { requireAdmin } from "../../core/middlewares/require-admin.js";

const WINDOW_MS = 15 * 60 * 1000;

/** Failed logins allowed per IP per window before 429 (successful logins do not count). */
export const LOGIN_ATTEMPTS_PER_WINDOW = 5;

/** Reset emails an IP may request per window, matched or not (ADR-0010). */
export const FORGOT_PASSWORD_REQUESTS_PER_WINDOW = 5;

/** Failed reset or change-password attempts allowed per IP per window. */
export const PASSWORD_ATTEMPTS_PER_WINDOW = 10;

const limiter = (limit: number, message: string, skipSuccessfulRequests: boolean) =>
  rateLimit({
    windowMs: WINDOW_MS,
    limit,
    skipSuccessfulRequests,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { message },
  });

const loginLimiter = limiter(LOGIN_ATTEMPTS_PER_WINDOW, "Too many login attempts. Try again in 15 minutes.", true);

const forgotPasswordLimiter = limiter(
  FORGOT_PASSWORD_REQUESTS_PER_WINDOW,
  "Too many reset requests. Try again in 15 minutes.",
  false,
);

const passwordLimiter = limiter(
  PASSWORD_ATTEMPTS_PER_WINDOW,
  "Too many password attempts. Try again in 15 minutes.",
  true,
);

export const authRouter = Router();

authRouter.post("/login", loginLimiter, login);
authRouter.post("/logout", logout);
authRouter.get("/me", requireAdmin, me);
authRouter.post("/forgot-password", forgotPasswordLimiter, forgotPassword);
authRouter.post("/reset-password", passwordLimiter, resetPassword);
authRouter.post("/change-password", passwordLimiter, requireAdmin, changePassword);

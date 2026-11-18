import type { RequestHandler } from "express";
import "../types/express.js";
import { HttpError } from "../middlewares/error-handler.js";
import {
  AUTH_COOKIE,
  authCookieOptions,
  authenticateAdmin,
  signAdminToken,
  tokenMaxAge,
} from "../services/auth.service.js";
import { loginSchema } from "../validators/auth.validator.js";

export const login: RequestHandler = async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);

  const admin = await authenticateAdmin(email, password);
  if (!admin) throw new HttpError(401, "Invalid email or password");

  const token = signAdminToken(admin);
  res.cookie(AUTH_COOKIE, token, { ...authCookieOptions(), maxAge: tokenMaxAge(token) });
  res.json(admin);
};

export const logout: RequestHandler = (_req, res) => {
  res.clearCookie(AUTH_COOKIE, authCookieOptions());
  res.status(204).end();
};

export const me: RequestHandler = (req, res) => {
  // requireAdmin runs first, so req.admin is always set here.
  if (!req.admin) throw new HttpError(401, "Not logged in");
  res.json(req.admin);
};

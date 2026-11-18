import type { RequestHandler } from "express";
import "../types/express.js";
import { AUTH_COOKIE, findAdminById, verifyAdminToken } from "../../modules/auth/auth.service.js";
import { HttpError } from "./error-handler.js";

/** Lets the request through only with a valid admin cookie; sets `req.admin`. */
export const requireAdmin: RequestHandler = async (req, _res, next) => {
  const token: unknown = req.cookies?.[AUTH_COOKIE];
  if (typeof token !== "string" || token === "") throw new HttpError(401, "Not logged in");

  const payload = verifyAdminToken(token);
  if (!payload) throw new HttpError(401, "Session is invalid or has expired");

  // The seed may have replaced the admin row since the token was issued.
  const admin = await findAdminById(payload.sub);
  if (!admin) throw new HttpError(401, "Session is invalid or has expired");

  req.admin = admin;
  next();
};

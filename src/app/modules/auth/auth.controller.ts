import type { RequestHandler, Response } from "express";
import "../../core/types/express.js";
import { HttpError } from "../../core/middlewares/error-handler.js";
import {
  AUTH_COOKIE,
  authCookieOptions,
  authenticateAdmin,
  changeAdminPassword,
  requestPasswordReset,
  resetAdminPassword,
  signAdminToken,
  tokenMaxAge,
  type SessionAdmin,
} from "./auth.service.js";
import { changePasswordSchema, forgotPasswordSchema, loginSchema, resetPasswordSchema } from "./dto/auth.dto.js";

/** Same answer whether or not the email matched, so the endpoint does not reveal the admin's address. */
export const FORGOT_PASSWORD_MESSAGE = "If that email belongs to the admin, a reset link is on its way.";

export const INVALID_RESET_LINK_MESSAGE = "This reset link is invalid or has expired. Request a new one.";

function setSessionCookie(res: Response, admin: SessionAdmin) {
  const token = signAdminToken(admin);
  res.cookie(AUTH_COOKIE, token, { ...authCookieOptions(), maxAge: tokenMaxAge(token) });
}

export const login: RequestHandler = async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);

  const admin = await authenticateAdmin(email, password);
  if (!admin) throw new HttpError(401, "Invalid email or password");

  setSessionCookie(res, admin);
  res.json({ id: admin.id, email: admin.email });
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

export const forgotPassword: RequestHandler = async (req, res) => {
  const { email } = forgotPasswordSchema.parse(req.body);
  await requestPasswordReset(email);
  res.status(202).json({ message: FORGOT_PASSWORD_MESSAGE });
};

export const resetPassword: RequestHandler = async (req, res) => {
  const { token, password } = resetPasswordSchema.parse(req.body);

  if (!(await resetAdminPassword(token, password))) throw new HttpError(400, INVALID_RESET_LINK_MESSAGE);

  // Every session is now invalid; drop this browser's stale cookie too.
  res.clearCookie(AUTH_COOKIE, authCookieOptions());
  res.status(204).end();
};

export const changePassword: RequestHandler = async (req, res) => {
  if (!req.admin) throw new HttpError(401, "Not logged in");
  const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);

  await changeAdminPassword(req.admin.id, currentPassword, newPassword);

  // Every session is signed out, this one included: the admin signs in again with the new password.
  res.clearCookie(AUTH_COOKIE, authCookieOptions());
  res.status(204).end();
};

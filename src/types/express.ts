import type { AuthAdmin } from "../services/auth.service.js";

declare module "express-serve-static-core" {
  interface Request {
    /** Set by `requireAdmin` once the auth cookie has been verified. */
    admin?: AuthAdmin;
  }
}

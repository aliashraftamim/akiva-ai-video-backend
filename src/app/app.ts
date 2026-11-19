import path from "node:path";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import compression from "compression";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { env } from "./config/env.js";
import { router } from "./routes.js";
import { errorHandler, notFound } from "./core/middlewares/error-handler.js";

export const app = express();

// Behind Nginx on the VPS, so trust the first proxy for correct client IPs.
app.set("trust proxy", 1);

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
app.use(compression());
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
if (env.NODE_ENV !== "test") app.use(morgan(env.NODE_ENV === "production" ? "combined" : "dev"));

app.use(
  "/api/v1",
  rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: "draft-8", legacyHeaders: false }),
);

app.use("/uploads", express.static(path.resolve(env.UPLOAD_DIR), { maxAge: "30d" }));
app.use("/api/v1", router);

app.use(notFound);
app.use(errorHandler);

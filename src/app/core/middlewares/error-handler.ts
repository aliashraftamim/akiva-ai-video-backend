import type { ErrorRequestHandler, RequestHandler } from "express";
import multer from "multer";
import { ZodError, z } from "zod";
import { env } from "../../config/env.js";

export type FieldErrors = Record<string, string[]>;

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    /** Per-field messages, sent in the same shape as zod's flattened errors. */
    public readonly fieldErrors?: FieldErrors,
  ) {
    super(message);
  }
}

/** A 400 "Validation failed" with per-field messages, like a thrown ZodError. */
export const validationError = (fieldErrors: FieldErrors) => new HttpError(400, "Validation failed", fieldErrors);

export const notFound: RequestHandler = (req, _res, next) => {
  next(new HttpError(404, `Route not found: ${req.method} ${req.originalUrl}`));
};

/** Maps multer's upload errors to client errors; the size limit becomes 413. */
function fromMulterError(err: multer.MulterError): HttpError {
  if (err.code === "LIMIT_FILE_SIZE") {
    return new HttpError(413, `The image must be ${env.MAX_UPLOAD_MB} MB or smaller.`);
  }
  if (err.code === "LIMIT_UNEXPECTED_FILE") {
    return new HttpError(400, `Unexpected file field: ${err.field ?? "unknown"}`);
  }
  return new HttpError(400, err.message);
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({ message: "Validation failed", errors: z.flattenError(err) });
    return;
  }

  const error: unknown = err instanceof multer.MulterError ? fromMulterError(err) : err;
  const status = error instanceof HttpError ? error.status : 500;
  if (status >= 500) console.error(error);

  const message = status >= 500 && env.NODE_ENV === "production" ? "Internal server error" : (error as Error).message;

  res
    .status(status)
    .json(
      error instanceof HttpError && error.fieldErrors
        ? { message, errors: { formErrors: [], fieldErrors: error.fieldErrors } }
        : { message },
    );
};

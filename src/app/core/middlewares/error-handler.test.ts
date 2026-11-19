import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import multer from "multer";
import { z } from "zod";
import { HttpError, errorHandler, notFound, validationError } from "./error-handler.js";

function mockResponse() {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
}

function handle(err: unknown) {
  const res = mockResponse();
  errorHandler(err, {} as Request, res as unknown as Response, vi.fn() as NextFunction);
  return res;
}

describe("errorHandler", () => {
  it("uses the status and message of an HttpError", () => {
    const res = handle(new HttpError(403, "Forbidden"));

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ message: "Forbidden" });
  });

  // api-spec.yaml (Error.errors) and the frontend ApiError expect zod's flattened shape.
  it("turns a ZodError into a 400 with flattened field errors", () => {
    const result = z.object({ name: z.string() }).safeParse({});
    const res = handle(result.error);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      message: "Validation failed",
      errors: { formErrors: [], fieldErrors: { name: [expect.any(String)] } },
    });
  });

  it("sends the field errors of a validationError in the same shape", () => {
    const res = handle(validationError({ banner: ["Upload a banner image."] }));

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      message: "Validation failed",
      errors: { formErrors: [], fieldErrors: { banner: ["Upload a banner image."] } },
    });
  });

  it("maps multer's file size limit to 413", () => {
    const res = handle(new multer.MulterError("LIMIT_FILE_SIZE", "banner"));

    expect(res.status).toHaveBeenCalledWith(413);
    expect(res.json).toHaveBeenCalledWith({ message: expect.stringMatching(/MB or smaller/) });
  });

  it("maps other multer errors to 400", () => {
    const res = handle(new multer.MulterError("LIMIT_UNEXPECTED_FILE", "avatar"));

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ message: "Unexpected file field: avatar" });
  });

  it("treats unknown errors as 500", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = handle(new Error("boom"));

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ message: "boom" });
  });
});

describe("notFound", () => {
  it("forwards a 404 HttpError naming the route", () => {
    const next = vi.fn();
    notFound({ method: "GET", originalUrl: "/api/v1/nope" } as Request, {} as Response, next);

    const err = next.mock.calls[0]?.[0];
    expect(err).toBeInstanceOf(HttpError);
    expect(err).toMatchObject({ status: 404, message: "Route not found: GET /api/v1/nope" });
  });
});

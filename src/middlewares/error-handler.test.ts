import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { HttpError, errorHandler, notFound } from "./error-handler.js";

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

  it("turns a ZodError into a 400 with the issues", () => {
    const result = z.object({ name: z.string() }).safeParse({});
    const res = handle(result.error);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      message: "Validation failed",
      errors: expect.arrayContaining([expect.objectContaining({ path: ["name"] })]),
    });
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
    notFound({ method: "GET", originalUrl: "/api/nope" } as Request, {} as Response, next);

    const err = next.mock.calls[0]?.[0];
    expect(err).toBeInstanceOf(HttpError);
    expect(err).toMatchObject({ status: 404, message: "Route not found: GET /api/nope" });
  });
});

import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { app } from "../../src/app/app.js";
import { prisma } from "../../src/app/core/lib/prisma.js";

afterAll(async () => {
  await prisma.$disconnect();
});

describe("GET /api/v1/health", () => {
  it("returns ok with the process uptime", async () => {
    const res = await request(app).get("/api/v1/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", uptime: expect.any(Number) });
  });

  it("can reach the test database", async () => {
    const [row] = await prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;

    expect(row?.db).toMatch(/_test$/);
  });
});

describe("unknown routes", () => {
  it("returns 404 with a JSON message", async () => {
    const res = await request(app).get("/api/v1/does-not-exist");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Route not found: GET /api/v1/does-not-exist" });
  });
});

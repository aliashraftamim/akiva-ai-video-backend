import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import pg from "pg";

/**
 * Resets the test database before the integration suite runs:
 * creates it if missing, drops and recreates the `public` schema,
 * then applies every migration with `prisma migrate deploy`.
 */
export default async function setup(): Promise<void> {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const dbName = decodeURIComponent(url.pathname.slice(1));

  // Guard against wiping a real database by mistake.
  if (!dbName.endsWith("_test")) {
    throw new Error(`Refusing to reset "${dbName}": the test database name must end with "_test".`);
  }

  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";
  adminUrl.search = "";
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (!rowCount) await admin.query(`CREATE DATABASE "${dbName.replaceAll('"', '""')}"`);
  } finally {
    await admin.end();
  }

  const testDbUrl = new URL(url);
  testDbUrl.search = "";
  const client = new pg.Client({ connectionString: testDbUrl.toString() });
  await client.connect();
  try {
    await client.query("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
  } finally {
    await client.end();
  }

  // Run the local Prisma CLI with node directly: no shell, so no npx/.cmd issues on Windows.
  const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy", "--config", "prisma7.config.ts"], {
    stdio: "inherit",
    env: process.env,
  });
}

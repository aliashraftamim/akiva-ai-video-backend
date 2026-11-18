/**
 * Creates or updates the single admin from ADMIN_EMAIL / ADMIN_PASSWORD.
 * Dev: `npm run db:seed`. Production (after `npm run build`): `node dist/scripts/seed.js`.
 */
import { ZodError, z } from "zod";
import { env } from "../app/config/env.js";
import { prisma } from "../app/core/lib/prisma.js";
import { seedAdmin } from "../app/modules/admin/admin.service.js";

try {
  const result = await seedAdmin(prisma, { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
  console.log(`Admin ${result.email}: ${result.action}`);
} catch (error) {
  if (error instanceof ZodError) {
    console.error("Seed failed:", z.flattenError(error).fieldErrors);
  } else {
    console.error("Seed failed:", error);
  }
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}

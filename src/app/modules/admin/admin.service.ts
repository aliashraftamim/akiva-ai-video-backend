import bcrypt from "bcryptjs";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import { adminSeedInputSchema, type AdminSeedInput } from "./dto/admin.dto.js";

export const BCRYPT_ROUNDS = 12;

export type AdminSeedResult = {
  action: "created" | "updated" | "unchanged";
  email: string;
};

/**
 * Makes sure exactly one admin exists with the given credentials (ADR-0003).
 * Safe to run any number of times: a new email or password updates the existing
 * row instead of adding a second admin, and identical input changes nothing.
 */
export async function seedAdmin(prisma: PrismaClient, input: AdminSeedInput): Promise<AdminSeedResult> {
  const { email, password } = adminSeedInputSchema.parse(input);

  return prisma.$transaction(async (tx) => {
    const admins = await tx.admin.findMany({ orderBy: { createdAt: "asc" } });
    // Prefer the row that already has this email; otherwise reuse the oldest one.
    const current = admins.find((admin) => admin.email === email) ?? admins[0];

    const extraIds = admins.filter((admin) => admin.id !== current?.id).map((admin) => admin.id);
    if (extraIds.length > 0) await tx.admin.deleteMany({ where: { id: { in: extraIds } } });

    if (!current) {
      await tx.admin.create({ data: { email, passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS) } });
      return { action: "created", email };
    }

    const samePassword = await bcrypt.compare(password, current.passwordHash);
    if (current.email === email && samePassword && extraIds.length === 0) {
      return { action: "unchanged", email };
    }

    await tx.admin.update({
      where: { id: current.id },
      data: {
        email,
        // A new password signs out existing sessions and voids reset links (ADR-0010).
        ...(samePassword
          ? {}
          : {
              passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
              sessionVersion: { increment: 1 },
              resetTokens: { deleteMany: {} },
            }),
      },
    });
    return { action: "updated", email };
  });
}

import { z } from "zod";

/** Body of POST /api/auth/login. */
export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  // Only bounded so a huge body cannot keep bcrypt busy; the real rules live in the seed validator.
  password: z.string().min(1).max(200),
});

export type LoginInput = z.infer<typeof loginSchema>;

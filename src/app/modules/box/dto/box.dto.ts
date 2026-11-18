import { z } from "zod";

export const DEFAULT_PAGE_SIZE = 24;
export const MAX_PAGE_SIZE = 50;

/** Query of GET /api/boxes. */
export const listBoxesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  // A blank search means "no filter".
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((value) => value || undefined),
});

export type ListBoxesQuery = z.infer<typeof listBoxesQuerySchema>;

export const BOX_NAME_MAX = 80;
export const WEBSITE_URL_MAX = 2048;

/** Text fields of POST /api/boxes (multipart); the banner file is checked separately. */
export const submitBoxSchema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(BOX_NAME_MAX, `Keep the name under ${BOX_NAME_MAX} characters.`),
  websiteUrl: z
    .string()
    .trim()
    .max(WEBSITE_URL_MAX, "The link is too long.")
    .pipe(
      z.url({
        protocol: /^https?$/,
        hostname: z.regexes.domain,
        error: "Enter a full link starting with https://",
      }),
    ),
  /** Honeypot: hidden from people, so a real visitor leaves it empty. */
  website: z.string().optional(),
});

export type SubmitBoxInput = z.infer<typeof submitBoxSchema>;

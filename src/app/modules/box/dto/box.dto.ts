import { z } from "zod";

export const DEFAULT_PAGE_SIZE = 24;
export const MAX_PAGE_SIZE = 50;

/** Free-text search; a blank search means "no filter". */
const searchQuery = z
  .string()
  .trim()
  .max(100)
  .optional()
  .transform((value) => value || undefined);

/** Query of GET /api/v1/boxes. */
export const listBoxesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  q: searchQuery,
});

export type ListBoxesQuery = z.infer<typeof listBoxesQuerySchema>;

export const BOX_NAME_MAX = 80;
export const WEBSITE_URL_MAX = 2048;

const boxName = z
  .string()
  .trim()
  .min(1, "Enter a name.")
  .max(BOX_NAME_MAX, `Keep the name under ${BOX_NAME_MAX} characters.`);

const websiteUrl = z
  .string()
  .trim()
  .max(WEBSITE_URL_MAX, "The link is too long.")
  .pipe(
    z.url({
      protocol: /^https?$/,
      hostname: z.regexes.domain,
      error: "Enter a full link starting with https://",
    }),
  );

export const BOX_TAGLINE_MAX = 80;
export const BOX_DESCRIPTION_MAX = 200;

/**
 * Optional owner-written text. Whitespace runs (including newlines) collapse to one space,
 * since the card shows it as a single paragraph; blank means "none" (null).
 */
const optionalText = (max: number, label: string) =>
  z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(max, `Keep the ${label} under ${max} characters.`))
    .transform((value) => value || null)
    .nullable();

const tagline = optionalText(BOX_TAGLINE_MAX, "tagline");
const description = optionalText(BOX_DESCRIPTION_MAX, "description");

/** Card colours an owner can pick; the frontend maps each name to its colours. */
export const BOX_ACCENT_COLORS = ["violet", "blue", "emerald", "amber", "rose", "slate"] as const;
export const BOX_HIGHLIGHTS_MAX = 3;
export const BOX_HIGHLIGHT_MAX = 40;
export const BOX_CTA_LABEL_MAX = 24;

/** A preset colour name; blank means the default style (null). */
const accentColor = z
  .union([z.literal(""), z.enum(BOX_ACCENT_COLORS, { error: "Pick one of the listed colours." })])
  .transform((value) => value || null)
  .nullable();

/**
 * Up to BOX_HIGHLIGHTS_MAX short points. Multipart sends one value as a string and repeated
 * fields as an array, so both are accepted. Blank entries are dropped.
 */
const highlights = z.preprocess(
  (value) => (typeof value === "string" ? [value] : value),
  z
    .array(
      z
        .string()
        .transform((value) => value.replace(/\s+/g, " ").trim())
        .pipe(z.string().max(BOX_HIGHLIGHT_MAX, `Keep each highlight under ${BOX_HIGHLIGHT_MAX} characters.`)),
    )
    .transform((items) => items.filter(Boolean))
    .pipe(z.array(z.string()).max(BOX_HIGHLIGHTS_MAX, `Add at most ${BOX_HIGHLIGHTS_MAX} highlights.`)),
);

const ctaLabel = optionalText(BOX_CTA_LABEL_MAX, "button text");

/** Text fields of POST /api/v1/boxes (multipart); the banner file is checked separately. */
export const submitBoxSchema = z.object({
  name: boxName,
  websiteUrl,
  tagline: tagline.optional(),
  description: description.optional(),
  accentColor: accentColor.optional(),
  highlights: highlights.optional(),
  ctaLabel: ctaLabel.optional(),
  /** Honeypot: hidden from people, so a real visitor leaves it empty. */
  website: z.string().optional(),
});

export type SubmitBoxInput = z.infer<typeof submitBoxSchema>;

export const boxStatusSchema = z.enum(["PENDING", "APPROVED", "REJECTED"]);

/** Query of GET /api/v1/admin/boxes; no status means every box, `q` matches name or link. */
export const listAdminBoxesQuerySchema = z.object({
  status: boxStatusSchema.optional(),
  q: searchQuery,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

export type ListAdminBoxesQuery = z.infer<typeof listAdminBoxesQuerySchema>;

/**
 * Body of PATCH /api/v1/admin/boxes/:id. Same rules as a submission for each field; `null`
 * or "" clears tagline, description, accentColor and ctaLabel; `[]` clears highlights.
 * Unknown keys (e.g. clickCount, slug) are rejected so they cannot be set by accident.
 */
export const updateBoxSchema = z
  .strictObject({
    status: boxStatusSchema.optional(),
    name: boxName.optional(),
    websiteUrl: websiteUrl.optional(),
    tagline: tagline.optional(),
    description: description.optional(),
    accentColor: accentColor.optional(),
    highlights: highlights.optional(),
    ctaLabel: ctaLabel.optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    error: "Send at least one field to change.",
  });

export type UpdateBoxInput = z.infer<typeof updateBoxSchema>;

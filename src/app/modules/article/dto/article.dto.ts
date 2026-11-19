import { z } from "zod";

export const DEFAULT_PAGE_SIZE = 24;
export const MAX_PAGE_SIZE = 50;

export const ARTICLE_TITLE_MAX = 200;
export const ARTICLE_EXCERPT_MAX = 500;
/** Markdown length cap; well below the 1 MB JSON body limit in app.ts. */
export const ARTICLE_CONTENT_MAX = 200_000;
export const SOURCE_URL_MAX = 2048;

/** Query of GET /api/v1/articles. */
export const listArticlesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

export type ListArticlesQuery = z.infer<typeof listArticlesQuerySchema>;

const title = z
  .string()
  .trim()
  .min(1, "Enter a title.")
  .max(ARTICLE_TITLE_MAX, `Keep the title under ${ARTICLE_TITLE_MAX} characters.`);

// Leading/trailing blank lines are dropped; inner whitespace is markdown and stays.
const content = z
  .string()
  .trim()
  .min(1, "Write or paste the article text.")
  .max(ARTICLE_CONTENT_MAX, "The article is too long.");

/** A blank optional text field means "none", so it is stored as null. */
const blankToNull = (value: string) => value || null;

const excerpt = z
  .string()
  .trim()
  .max(ARTICLE_EXCERPT_MAX, `Keep the excerpt under ${ARTICLE_EXCERPT_MAX} characters.`)
  .transform(blankToNull);

const sourceUrl = z
  .string()
  .trim()
  .max(SOURCE_URL_MAX, "The link is too long.")
  .pipe(
    z.union([
      z.literal(""),
      z.url({ protocol: /^https?$/, hostname: z.regexes.domain, error: "Enter a full link starting with https://" }),
    ]),
  )
  .transform(blankToNull);

const fields = {
  title,
  content,
  excerpt: excerpt.nullish(),
  sourceUrl: sourceUrl.nullish(),
  /** true publishes (keeping the first publish date), false turns it back into a draft. */
  published: z.boolean().optional(),
};

/** Body of POST /api/v1/admin/articles; unknown keys (e.g. slug, publishedAt) are rejected. */
export const createArticleSchema = z.strictObject(fields);

export type CreateArticleInput = z.infer<typeof createArticleSchema>;

/** Body of PATCH /api/v1/admin/articles/:id: any subset of the create fields, at least one. */
export const updateArticleSchema = z
  .strictObject({ ...fields, title: title.optional(), content: content.optional() })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    error: "Send at least one field to change.",
  });

export type UpdateArticleInput = z.infer<typeof updateArticleSchema>;

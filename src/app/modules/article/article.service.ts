import { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../core/lib/prisma.js";
import { createWithUniqueSlug, slugify } from "../../core/lib/slug.js";
import { HttpError } from "../../core/middlewares/error-handler.js";
import type { CreateArticleInput, ListArticlesQuery, UpdateArticleInput } from "./dto/article.dto.js";

export const ARTICLE_SLUG_MAX = 80;

/** URL-safe slug from an article title; falls back to "article" when nothing Latin is left. */
export const toArticleSlug = (title: string) => slugify(title, "article", ARTICLE_SLUG_MAX);

const summarySelect = {
  id: true,
  title: true,
  slug: true,
  excerpt: true,
  publishedAt: true,
} satisfies Prisma.ArticleSelect;

const articleSelect = { ...summarySelect, content: true, sourceUrl: true } satisfies Prisma.ArticleSelect;

export type ArticleSummary = Prisma.ArticleGetPayload<{ select: typeof summarySelect }>;
export type Article = Prisma.ArticleGetPayload<{ select: typeof articleSelect }>;

/** Only articles with a publish date are public; null means draft. */
const published = { publishedAt: { not: null } } satisfies Prisma.ArticleWhereInput;

const articleNotFound = () => new HttpError(404, "Article not found");

const isNotFound = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";

/** Published articles, newest first; `id` keeps pagination stable on ties. */
export async function listPublishedArticles({ page, pageSize }: ListArticlesQuery) {
  const [items, total] = await prisma.$transaction([
    prisma.article.findMany({
      where: published,
      orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: summarySelect,
    }),
    prisma.article.count({ where: published }),
  ]);

  return { page, pageSize, total, items };
}

/** A published article by slug; drafts and unknown slugs are both 404. */
export async function getPublishedArticle(slug: string): Promise<Article> {
  const article = await prisma.article.findFirst({ where: { slug, ...published }, select: articleSelect });
  if (!article) throw articleNotFound();
  return article;
}

/** Every article, drafts included, newest first (the admin list is not paginated). */
export async function listAllArticles(): Promise<{ items: Article[] }> {
  const items = await prisma.article.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: articleSelect,
  });
  return { items };
}

/** Creates an article with a unique slug from its title; a taken slug gets a random suffix. */
export async function createArticle({ published, ...input }: CreateArticleInput): Promise<Article> {
  return createWithUniqueSlug(toArticleSlug(input.title), (slug) =>
    prisma.article.create({
      data: { ...input, slug, publishedAt: published ? new Date() : null },
      select: articleSelect,
    }),
  );
}

/**
 * Edits an article. The slug never changes, so renaming does not break shared links.
 * Publishing an already published article keeps its original date.
 */
export async function updateArticle(id: string, { published, ...input }: UpdateArticleInput): Promise<Article> {
  const data: Prisma.ArticleUpdateInput = { ...input };

  if (published === false) data.publishedAt = null;
  if (published === true) {
    const current = await prisma.article.findUnique({ where: { id }, select: { publishedAt: true } });
    if (!current) throw articleNotFound();
    if (!current.publishedAt) data.publishedAt = new Date();
  }

  try {
    return await prisma.article.update({ where: { id }, data, select: articleSelect });
  } catch (error) {
    throw isNotFound(error) ? articleNotFound() : error;
  }
}

export async function deleteArticle(id: string): Promise<void> {
  try {
    await prisma.article.delete({ where: { id }, select: { id: true } });
  } catch (error) {
    throw isNotFound(error) ? articleNotFound() : error;
  }
}

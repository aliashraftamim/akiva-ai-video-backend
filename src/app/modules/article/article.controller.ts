import type { RequestHandler } from "express";
import {
  createArticle,
  deleteArticle,
  getPublishedArticle,
  listAllArticles,
  listPublishedArticles,
  updateArticle,
} from "./article.service.js";
import { createArticleSchema, listArticlesQuerySchema, updateArticleSchema } from "./dto/article.dto.js";

// Public (published articles only).

export const listArticles: RequestHandler = async (req, res) => {
  res.json(await listPublishedArticles(listArticlesQuerySchema.parse(req.query)));
};

export const getArticle: RequestHandler<{ slug: string }> = async (req, res) => {
  res.json(await getPublishedArticle(req.params.slug));
};

// Admin (mounted under /api/v1/admin/articles, behind requireAdmin).

export const listArticlesForAdmin: RequestHandler = async (_req, res) => {
  res.json(await listAllArticles());
};

export const createArticleForAdmin: RequestHandler = async (req, res) => {
  res.status(201).json(await createArticle(createArticleSchema.parse(req.body ?? {})));
};

export const updateArticleForAdmin: RequestHandler<{ id: string }> = async (req, res) => {
  res.json(await updateArticle(req.params.id, updateArticleSchema.parse(req.body ?? {})));
};

export const deleteArticleForAdmin: RequestHandler<{ id: string }> = async (req, res) => {
  await deleteArticle(req.params.id);
  res.status(204).end();
};

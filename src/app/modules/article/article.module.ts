import { Router } from "express";
import {
  createArticleForAdmin,
  deleteArticleForAdmin,
  getArticle,
  listArticles,
  listArticlesForAdmin,
  updateArticleForAdmin,
} from "./article.controller.js";

export const articleRouter = Router();

articleRouter.get("/", listArticles);
articleRouter.get("/:slug", getArticle);

/** Article management; mounted at /api/v1/admin/articles, so requireAdmin already ran. */
export const adminArticleRouter = Router();

adminArticleRouter.get("/", listArticlesForAdmin);
adminArticleRouter.post("/", createArticleForAdmin);
adminArticleRouter.patch("/:id", updateArticleForAdmin);
adminArticleRouter.delete("/:id", deleteArticleForAdmin);

import type { RequestHandler } from "express";
import { z } from "zod";
import { HttpError, validationError, type FieldErrors } from "../../core/middlewares/error-handler.js";
import { createSubmission, deleteBox, listAdminBoxes, listPublicBoxes, updateBox } from "./box.service.js";
import { listAdminBoxesQuerySchema, listBoxesQuerySchema, submitBoxSchema, updateBoxSchema } from "./dto/box.dto.js";

export const listBoxes: RequestHandler = async (req, res) => {
  const query = listBoxesQuerySchema.parse(req.query);
  res.json(await listPublicBoxes(query));
};

/** POST /api/v1/boxes: runs after `uploadBanner`, so text fields are in req.body and the image in req.file. */
export const submitBox: RequestHandler = async (req, res) => {
  const body: Record<string, unknown> = req.body ?? {};

  // Honeypot filled → a bot. Reject before doing any work; nothing is saved.
  if (typeof body.website === "string" && body.website.trim() !== "") {
    throw new HttpError(400, "Submission rejected.");
  }

  const parsed = submitBoxSchema.safeParse(body);
  const fieldErrors: FieldErrors = parsed.success ? {} : (z.flattenError(parsed.error).fieldErrors as FieldErrors);
  if (!req.file) fieldErrors.banner = ["Upload a banner image."];
  if (!parsed.success || !req.file) throw validationError(fieldErrors);

  const { name, websiteUrl, tagline, description } = parsed.data;
  await createSubmission({ name, websiteUrl, tagline, description, banner: req.file.buffer });
  res.status(201).json({ message: "Submitted for review." });
};

// Admin moderation (mounted under /api/v1/admin/boxes, behind requireAdmin).

export const listBoxesForAdmin: RequestHandler = async (req, res) => {
  res.json(await listAdminBoxes(listAdminBoxesQuerySchema.parse(req.query)));
};

export const updateBoxForAdmin: RequestHandler<{ id: string }> = async (req, res) => {
  res.json(await updateBox(req.params.id, updateBoxSchema.parse(req.body ?? {})));
};

export const deleteBoxForAdmin: RequestHandler<{ id: string }> = async (req, res) => {
  await deleteBox(req.params.id);
  res.status(204).end();
};

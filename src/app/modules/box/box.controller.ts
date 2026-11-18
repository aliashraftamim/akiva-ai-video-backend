import type { RequestHandler } from "express";
import { z } from "zod";
import { HttpError, validationError, type FieldErrors } from "../../core/middlewares/error-handler.js";
import { createSubmission, listPublicBoxes } from "./box.service.js";
import { listBoxesQuerySchema, submitBoxSchema } from "./dto/box.dto.js";

export const listBoxes: RequestHandler = async (req, res) => {
  const query = listBoxesQuerySchema.parse(req.query);
  res.json(await listPublicBoxes(query));
};

/** POST /api/boxes: runs after `uploadBanner`, so text fields are in req.body and the image in req.file. */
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

  await createSubmission({ name: parsed.data.name, websiteUrl: parsed.data.websiteUrl, banner: req.file.buffer });
  res.status(201).json({ message: "Submitted for review." });
};

import { Router } from "express";
import { goToBox } from "./click.controller.js";

/** Mounted at /api/v1/go. */
export const clickRouter = Router();

clickRouter.get("/:id", goToBox);

import { Router } from "express";
import { goToBox } from "./click.controller.js";

/** Mounted at /api/go. */
export const clickRouter = Router();

clickRouter.get("/:id", goToBox);

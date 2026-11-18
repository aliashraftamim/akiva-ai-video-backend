import multer from "multer";
import { env } from "../../config/env.js";
import { validationError } from "./error-handler.js";

export const ACCEPTED_BANNER_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const BANNER_TYPE_ERROR = "Use a JPEG, PNG or WebP image.";

/**
 * Parses a multipart form with one `banner` image into memory (`req.file`) and its text
 * fields into `req.body`. Size over MAX_UPLOAD_MB → 413; other types → 400. The declared
 * type is only a first filter: the service checks the real format with sharp.
 */
export const uploadBanner = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_MB * 1024 * 1024,
    files: 1,
    fields: 10,
    fieldSize: 8 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    if (ACCEPTED_BANNER_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(validationError({ banner: [BANNER_TYPE_ERROR] }));
  },
}).single("banner");

import fs from "fs";
import path from "path";
import multer from "multer";

const uploadDir = path.resolve(process.cwd(), "uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "");
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${uniqueSuffix}${ext}`);
  },
});

export const upload = multer({ storage });

const ALLOWED_OWNERSHIP_EXTENSIONS = new Set([
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".doc",
  ".docx",
]);

const ALLOWED_OWNERSHIP_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

const MAX_OWNERSHIP_DOC_SIZE = 10 * 1024 * 1024; // 10 MB

export const uploadOwnershipDocument = multer({
  storage,
  limits: { fileSize: MAX_OWNERSHIP_DOC_SIZE },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const mime = String(file.mimetype || "").toLowerCase();
    if (!ALLOWED_OWNERSHIP_EXTENSIONS.has(ext) || !ALLOWED_OWNERSHIP_MIME_TYPES.has(mime)) {
      const err = new Error(
        "Invalid file type. Allowed types: PDF, JPG, JPEG, PNG, WEBP, DOC, DOCX"
      );
      err.status = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

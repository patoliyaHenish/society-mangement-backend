import express from "express";
import {
  createSociety,
  deleteSociety,
  getSocieties,
  getSocietyOptions,
  getSocietyById,
  restoreSociety,
  updateSociety,
} from "../controllers/society.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizePermission } from "../middleware/permission.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  createSocietySchema,
  updateSocietySchema,
} from "../validators/society.validator.js";

const router = express.Router();

router.use(authenticate);

router.get("/options", getSocietyOptions);
router.get("/", authorizePermission("societies.view"), getSocieties);
router.get("/:id", authorizePermission("societies.view"), getSocietyById);
router.post(
  "/",
  authorizePermission("societies.create"),
  validate(createSocietySchema),
  createSociety
);
router.put(
  "/:id",
  authorizePermission("societies.update"),
  validate(updateSocietySchema),
  updateSociety
);
router.patch("/:id/restore", authorizePermission("societies.restore"), restoreSociety);
router.delete("/:id", authorizePermission("societies.delete"), deleteSociety);

export default router;

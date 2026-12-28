import express from "express";
import {
  createSocietyStructure,
  deleteSocietyStructure,
  restoreSocietyStructure,
  getSocietyOptions,
  getStructureOptions,
  getSocietyStructureById,
  getSocietyStructures,
  reorderSocietyStructures,
  updateSocietyStructure,
  updateSocietyStructureStatus,
} from "../controllers/societyStructureController.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizePermission } from "../middleware/permission.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  createSocietyStructureSchema,
  reorderSocietyStructuresSchema,
  updateSocietyStructureSchema,
  updateSocietyStructureStatusSchema,
} from "../validators/societyStructureValidator.js";

const router = express.Router();

router.use(authenticate);

router.get(
  "/societies",
  authorizePermission("society_structure.view"),
  getSocietyOptions
);

router.get(
  "/options",
  authorizePermission("society_structure.view"),
  getStructureOptions
);

router.get(
  "/",
  authorizePermission("society_structure.view"),
  getSocietyStructures
);

router.patch(
  "/reorder",
  authorizePermission("society_structure.reorder"),
  validate(reorderSocietyStructuresSchema),
  reorderSocietyStructures
);

router.get(
  "/:id",
  authorizePermission("society_structure.view"),
  getSocietyStructureById
);

router.post(
  "/",
  authorizePermission("society_structure.create"),
  validate(createSocietyStructureSchema),
  createSocietyStructure
);

router.put(
  "/:id",
  authorizePermission("society_structure.update"),
  validate(updateSocietyStructureSchema),
  updateSocietyStructure
);

router.patch(
  "/:id/status",
  authorizePermission("society_structure.change_status"),
  validate(updateSocietyStructureStatusSchema),
  updateSocietyStructureStatus
);

router.patch(
  "/:id/restore",
  authorizePermission("society_structure.restore"),
  restoreSocietyStructure
);

router.delete(
  "/:id",
  authorizePermission("society_structure.delete"),
  deleteSocietyStructure
);

export default router;

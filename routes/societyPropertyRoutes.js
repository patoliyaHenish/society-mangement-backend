import express from "express";
import {
  createSocietyProperty,
  deleteSocietyProperty,
  getPropertyFloorsByPropertyId,
  getSocietyPropertyOptions,
  restoreSocietyProperty,
  getSocietyProperties,
  getSocietyPropertyById,
  updateSocietyProperty,
  updateSocietyPropertyStatus,
} from "../controllers/societyPropertyController.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizePermission } from "../middleware/permission.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  createSocietyPropertySchema,
  updateSocietyPropertySchema,
  updateSocietyPropertyStatusSchema,
} from "../validators/societyPropertyValidator.js";

const router = express.Router();

router.use(authenticate);

router.get("/options", getSocietyPropertyOptions);
router.get(
  "/",
  authorizePermission("society_property.view"),
  getSocietyProperties
);

router.get(
  "/:id/floors",
  authorizePermission("society_property.view"),
  getPropertyFloorsByPropertyId
);

router.get(
  "/:id",
  authorizePermission("society_property.view"),
  getSocietyPropertyById
);

router.post(
  "/",
  authorizePermission("society_property.create"),
  validate(createSocietyPropertySchema),
  createSocietyProperty
);

router.put(
  "/:id",
  authorizePermission("society_property.update"),
  validate(updateSocietyPropertySchema),
  updateSocietyProperty
);

router.patch(
  "/:id/status",
  authorizePermission("society_property.change_status"),
  validate(updateSocietyPropertyStatusSchema),
  updateSocietyPropertyStatus
);

router.patch(
  "/:id/restore",
  authorizePermission("society_property.restore"),
  restoreSocietyProperty
);

router.delete(
  "/:id",
  authorizePermission("society_property.delete"),
  deleteSocietyProperty
);

export default router;

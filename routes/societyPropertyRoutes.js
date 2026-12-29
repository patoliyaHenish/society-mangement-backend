import express from "express";
import {
  createSocietyProperty,
  deleteSocietyProperty,
  restoreSocietyProperty,
  getSocietyProperties,
  getSocietyPropertyById,
  updateSocietyProperty,
  updateSocietyPropertyOccupancy,
  updateSocietyPropertyStatus,
} from "../controllers/societyPropertyController.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizePermission } from "../middleware/permission.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  createSocietyPropertySchema,
  updateSocietyPropertyOccupancySchema,
  updateSocietyPropertySchema,
  updateSocietyPropertyStatusSchema,
} from "../validators/societyPropertyValidator.js";

const router = express.Router();

router.use(authenticate);

router.get(
  "/",
  authorizePermission("society_property.view"),
  getSocietyProperties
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
  "/:id/occupancy",
  authorizePermission("society_property.change_occupancy"),
  validate(updateSocietyPropertyOccupancySchema),
  updateSocietyPropertyOccupancy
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

import express from "express";
import {
  addPropertyFamilyMember,
  assignPropertyOwner,
  assignPropertyTenant,
  createResident,
  getPropertyResidentsOptions,
  getResidentById,
  getResidents,
  updateResident,
  updateResidentStatus,
} from "../controllers/residentController.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizePermission } from "../middleware/permission.middleware.js";

const router = express.Router();

router.use(authenticate);

router.get("/", authorizePermission("resident.view"), getResidents);
router.get(
  "/property/:propertyId/options",
  authorizePermission("resident.view"),
  getPropertyResidentsOptions
);
router.get("/:id", authorizePermission("resident.view"), getResidentById);
router.post("/", authorizePermission("resident.create"), createResident);
router.put("/:id", authorizePermission("resident.update"), updateResident);
router.patch(
  "/:id/status",
  authorizePermission("resident.change_status"),
  updateResidentStatus
);

router.post(
  "/owners",
  authorizePermission("property_owner.manage"),
  assignPropertyOwner
);
router.post(
  "/tenants",
  authorizePermission("property_tenant.manage"),
  assignPropertyTenant
);
router.post(
  "/family-members",
  authorizePermission("property_family_member.manage"),
  addPropertyFamilyMember
);

export default router;

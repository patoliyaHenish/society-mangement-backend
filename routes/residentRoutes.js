import express from "express";
import {
  addPropertyFamilyMember,
  assignPropertyOwner,
  assignPropertyTenant,
  changeFamilyMemberStatus,
  changeTenancyStatus,
  checkDuplicateResident,
  createResident,
  deleteResident,
  getResidentOptions,
  restoreResident,
  endPropertyOwnership,
  exportResidents,
  getPropertyResidentsOptions,
  getResidentActivity,
  getResidentById,
  getResidentFamilyMembers,
  getResidentOwnerships,
  getResidentProperties,
  getResidentRelationships,
  getResidentTenancies,
  getResidents,
  importResidents,
  renewOrTerminateTenant,
  searchResidents,
  transferPropertyOwnership,
  updatePropertyFamilyMember,
  updatePropertyOwnership,
  updatePropertyTenant,
  updateResident,
  updateResidentStatus,
} from "../controllers/residentController.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizePermission } from "../middleware/permission.middleware.js";

const router = express.Router();

router.use(authenticate);

router.get("/options", getResidentOptions);
router.get("/", authorizePermission("resident.view"), getResidents);
router.get("/export", authorizePermission("resident.export"), exportResidents);
router.post("/import", authorizePermission("resident.import"), importResidents);
router.get("/search", authorizePermission("resident.view"), searchResidents);
router.get(
  "/check-duplicate",
  authorizePermission("resident.view"),
  checkDuplicateResident
);
router.get(
  "/property/:propertyId/options",
  authorizePermission("resident.view"),
  getPropertyResidentsOptions
);
router.get("/:id", authorizePermission("resident.view"), getResidentById);
router.get(
  "/:id/relationships",
  authorizePermission("resident.view"),
  getResidentRelationships
);
router.get(
  "/:id/properties",
  authorizePermission("resident.view"),
  getResidentProperties
);
router.get(
  "/:id/ownerships",
  authorizePermission("resident.view"),
  getResidentOwnerships
);
router.post(
  "/:id/ownerships",
  authorizePermission("property_owner.manage"),
  assignPropertyOwner
);
router.get(
  "/:id/tenancies",
  authorizePermission("resident.view"),
  getResidentTenancies
);
router.post(
  "/:id/tenancies",
  authorizePermission("property_tenant.manage"),
  assignPropertyTenant
);
router.get(
  "/:id/family-members",
  authorizePermission("resident.view"),
  getResidentFamilyMembers
);
router.post(
  "/:id/family-members",
  authorizePermission("property_family_member.manage"),
  addPropertyFamilyMember
);
router.get(
  "/:id/activity",
  authorizePermission("resident.history.view"),
  getResidentActivity
);
router.get(
  "/:id/history",
  authorizePermission("resident.history.view"),
  getResidentActivity
);
router.post("/", authorizePermission("resident.create"), createResident);
router.put("/:id", authorizePermission("resident.update"), updateResident);
router.patch(
  "/:id/status",
  authorizePermission("resident.change_status"),
  updateResidentStatus
);
router.patch(
  "/:id/restore",
  authorizePermission("resident.restore"),
  restoreResident
);
router.delete(
  "/:id",
  authorizePermission("resident.delete"),
  deleteResident
);

export default router;

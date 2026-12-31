import express from "express";
import {
  changeOccupancyStatus,
  createOccupancy,
  getEligibleOwners,
  getEligibleTenants,
  getOccupancies,
  getOccupancyById,
  getOccupancyHistory,
  getOccupancySummary,
  moveOutOccupant,
  updateOccupancy,
} from "../controllers/occupancyController.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizePermission } from "../middleware/permission.middleware.js";

const router = express.Router();

router.use(authenticate);

router.get("/summary", authorizePermission("occupancy.view"), getOccupancySummary);
router.get("/eligible/owners", authorizePermission("occupancy.view"), getEligibleOwners);
router.get("/eligible/tenants", authorizePermission("occupancy.view"), getEligibleTenants);
router.get("/", authorizePermission("occupancy.view"), getOccupancies);
router.get("/:id/history", authorizePermission("occupancy.view"), getOccupancyHistory);
router.get("/:id", authorizePermission("occupancy.view"), getOccupancyById);
router.post("/", authorizePermission("occupancy.create"), createOccupancy);
router.put("/:id", authorizePermission("occupancy.update"), updateOccupancy);
router.patch("/:id/move-out", authorizePermission("occupancy.move_out"), moveOutOccupant);
router.patch("/:id/status", authorizePermission("occupancy.change_status"), changeOccupancyStatus);

export default router;

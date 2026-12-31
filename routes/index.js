import express from "express";
import authRoutes from "./auth.route.js";
import societyRoutes from "./society.route.js";
import userRoutes from "./user.route.js";
import permissionRoutes from "./permission.route.js";
import societyStructureRoutes from "./societyStructureRoutes.js";
import societyPropertyRoutes from "./societyPropertyRoutes.js";
import residentRoutes from "./residentRoutes.js";
import ownershipRoutes from "./ownershipRoutes.js";
import tenantRoutes from "./tenantRoutes.js";
import familyMemberRoutes from "./familyMemberRoutes.js";
import occupancyRoutes from "./occupancyRoutes.js";
import activityHistoryRoutes from "./activityHistoryRoutes.js";
import apiErrorRoutes from "./apiErrorRoutes.js";

const router = express.Router();

router.use("/auth", authRoutes);
router.use("/societies", societyRoutes);
router.use("/users", userRoutes);
router.use("/permissions", permissionRoutes);
router.use("/society-structures", societyStructureRoutes);
router.use("/society-properties", societyPropertyRoutes);
router.use("/residents", residentRoutes);
router.use("/ownerships", ownershipRoutes);
router.use("/tenants", tenantRoutes);
router.use("/family-members", familyMemberRoutes);
router.use("/occupancies", occupancyRoutes);
router.use("/activity-history", activityHistoryRoutes);
router.use("/api-errors", apiErrorRoutes);

export default router;
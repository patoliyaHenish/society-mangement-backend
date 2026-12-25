import express from "express";
import authRoutes from "./auth.route.js";
import societyRoutes from "./society.route.js";
import userRoutes from "./user.route.js";
import permissionRoutes from "./permission.route.js";
import societyStructureRoutes from "./societyStructureRoutes.js";
import societyPropertyRoutes from "./societyPropertyRoutes.js";
import residentRoutes from "./residentRoutes.js";

const router = express.Router();

router.use("/auth", authRoutes);
router.use("/societies", societyRoutes);
router.use("/users", userRoutes);
router.use("/permissions", permissionRoutes);
router.use("/society-structures", societyStructureRoutes);
router.use("/society-properties", societyPropertyRoutes);
router.use("/residents", residentRoutes);

export default router;
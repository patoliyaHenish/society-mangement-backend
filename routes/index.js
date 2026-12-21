import express from "express";
import authRoutes from "./auth.route.js";
import societyRoutes from "./society.route.js";
import userRoutes from "./user.route.js";
import permissionRoutes from "./permission.route.js";

const router = express.Router();

router.use("/auth", authRoutes);
router.use("/societies", societyRoutes);
router.use("/users", userRoutes);
router.use("/permissions", permissionRoutes);

export default router;
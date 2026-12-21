import express from "express";
import { getPermissions } from "../controllers/permission.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizePermission } from "../middleware/permission.middleware.js";

const router = express.Router();

router.use(authenticate);
router.get("/", authorizePermission("permissions.view"), getPermissions);

export default router;

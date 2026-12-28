import express from "express";
import {
  getActivityById,
  getActivityHistory,
} from "../controllers/activityHistoryController.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizePermission } from "../middleware/permission.middleware.js";

const router = express.Router();

router.use(authenticate);

router.get("/", authorizePermission("activity_history.view"), getActivityHistory);
router.get("/:id", authorizePermission("activity_history.view"), getActivityById);

export default router;

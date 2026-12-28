import express from "express";
import {
  assignPropertyTenant,
  changeTenancyStatus,
  getTenantById,
  getTenants,
  renewOrTerminateTenant,
  updatePropertyTenant,
} from "../controllers/tenantController.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizePermission } from "../middleware/permission.middleware.js";

const router = express.Router();

router.use(authenticate);

router.get("/", authorizePermission("tenant.view"), getTenants);
router.get("/:id", authorizePermission("tenant.view"), getTenantById);
router.post("/", authorizePermission("tenant.create"), assignPropertyTenant);
router.put("/:id", authorizePermission("tenant.update"), updatePropertyTenant);
router.patch("/:id/action", authorizePermission("tenant.renew"), renewOrTerminateTenant);
router.patch("/:id/status", authorizePermission("tenant.change_status"), changeTenancyStatus);

export default router;

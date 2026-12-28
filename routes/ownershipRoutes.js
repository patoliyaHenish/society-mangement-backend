import express from "express";
import {
  assignPropertyOwner,
  deleteOwnership,
  endPropertyOwnership,
  getOwnershipById,
  getOwnerships,
  transferPropertyOwnership,
  updatePropertyOwnership,
} from "../controllers/ownershipController.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizePermission } from "../middleware/permission.middleware.js";

const router = express.Router();

router.use(authenticate);

router.get("/", authorizePermission("ownership.view"), getOwnerships);
router.get("/:id", authorizePermission("ownership.view"), getOwnershipById);
router.post("/", authorizePermission("ownership.create"), assignPropertyOwner);
router.post("/transfer", authorizePermission("ownership.transfer"), transferPropertyOwnership);
router.put("/:id", authorizePermission("ownership.update"), updatePropertyOwnership);
router.patch("/:id/end", authorizePermission("ownership.end"), endPropertyOwnership);
router.delete("/:id", authorizePermission("ownership.delete"), deleteOwnership);

export default router;

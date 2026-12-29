import express from "express";
import {
  changeOwnershipStatus,
  createOwnership,
  deleteOwnership,
  downloadOwnershipDocument,
  endPropertyOwnership,
  getOwnershipById,
  getOwnershipStatusHistory,
  getOwnerships,
  getPropertyOwnershipHistory,
  transferPropertyOwnership,
  updateOwnership,
} from "../controllers/ownershipController.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizePermission } from "../middleware/permission.middleware.js";
import { uploadOwnershipDocument } from "../middleware/upload.middleware.js";

const router = express.Router();

router.use(authenticate);

router.get("/", authorizePermission("ownership.view"), getOwnerships);
router.get(
  "/property/:propertyId/history",
  authorizePermission("ownership.view_history"),
  getPropertyOwnershipHistory
);
router.get(
  "/:id/status-history",
  authorizePermission("ownership.view_history"),
  getOwnershipStatusHistory
);
router.get(
  "/:id/document/download",
  authorizePermission("ownership.view"),
  downloadOwnershipDocument
);
router.get("/:id", authorizePermission("ownership.view"), getOwnershipById);
router.post(
  "/",
  authorizePermission("ownership.create"),
  uploadOwnershipDocument.single("document"),
  createOwnership
);
router.post("/transfer", authorizePermission("ownership.transfer"), transferPropertyOwnership);
router.put(
  "/:id",
  authorizePermission("ownership.update"),
  uploadOwnershipDocument.single("document"),
  updateOwnership
);
router.patch(
  "/:id/status",
  authorizePermission("ownership.change_status"),
  changeOwnershipStatus
);
router.patch("/:id/end", authorizePermission("ownership.end"), endPropertyOwnership);
router.delete("/:id", authorizePermission("ownership.delete"), deleteOwnership);

export default router;

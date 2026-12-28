import express from "express";
import {
  addPropertyFamilyMember,
  changeFamilyMemberStatus,
  getFamilyMemberById,
  getFamilyMembers,
  updatePropertyFamilyMember,
} from "../controllers/familyMemberController.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizePermission } from "../middleware/permission.middleware.js";

const router = express.Router();

router.use(authenticate);

router.get("/", authorizePermission("family_member.view"), getFamilyMembers);
router.get("/:id", authorizePermission("family_member.view"), getFamilyMemberById);
router.post("/", authorizePermission("family_member.create"), addPropertyFamilyMember);
router.put("/:id", authorizePermission("family_member.update"), updatePropertyFamilyMember);
router.patch("/:id/status", authorizePermission("family_member.change_status"), changeFamilyMemberStatus);

export default router;

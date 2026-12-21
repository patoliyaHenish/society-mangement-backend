import express from "express";
import {
  createResidentOwner,
  updateResidentOwner,
} from "../controllers/user.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizePermission } from "../middleware/permission.middleware.js";

const router = express.Router();

router.use(authenticate);

router.post(
  "/resident-owner",
  authorizePermission("societies.create_admin"),
  createResidentOwner
);
router.put(
  "/resident-owner/:id",
  authorizePermission("societies.update_admin"),
  updateResidentOwner
);
router.put(
  "/resident-owner/:id",
  authorizePermission("societies.update_admin"),
  updateResidentOwner
);

export default router;

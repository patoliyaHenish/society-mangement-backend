import express from "express";
import { changePassword, getProfile, login, logout, updateProfile } from "../controllers/auth.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { upload } from "../middleware/upload.middleware.js";

const router = express.Router();

router.post("/login", login);
router.post("/logout", logout);
router.get("/profile", authenticate, getProfile);
router.put("/profile", authenticate, upload.single("profile_image"), updateProfile);
router.post("/change-password", authenticate, changePassword);

export default router;

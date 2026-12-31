import express from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizePermission } from "../middleware/permission.middleware.js";
import { deleteApiError, listApiErrors } from "../controllers/apiErrorController.js";

const router = express.Router();

router.get("/", authenticate, authorizePermission("apierror.list"), listApiErrors);
router.delete("/:id", authenticate, authorizePermission("apierror.delete"), deleteApiError);

export default router;

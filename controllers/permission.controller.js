import { handleServerError } from "../utils/erroHandler.js";
import pool from "../config/db.js";

export const getPermissions = async (_req, res) => {
  try {
    const [rows] = await pool.query(
      "SELECT id, permissionName, description, createdAt, updatedAt FROM permissions ORDER BY id ASC"
    );

    return res.status(200).json({
      success: true,
      permissions: rows,
    });
  } catch (error) {
    console.error("Get permissions error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

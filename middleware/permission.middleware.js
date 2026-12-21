import pool from "../config/db.js";

export const authorizePermission = (permissionName) => {
  return async (req, res, next) => {
    try {
      let roleId = req.user?.roleId;

      if (!roleId) {
        const userId = req.user?.userId ?? req.user?.id;
        if (userId) {
          const [userRows] = await pool.query(
            "SELECT role_id FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1",
            [userId]
          );
          roleId = userRows[0]?.role_id;
        }
      }

      if (!roleId) {
        return res.status(403).json({
          success: false,
          message: "Forbidden: missing role",
        });
      }

      const [rows] = await pool.query(
        `SELECT 1
         FROM role_permissions rp
         INNER JOIN permissions p ON rp.permissionId = p.id
         WHERE rp.roleId = ? AND p.permissionName = ?
         LIMIT 1`,
        [roleId, permissionName]
      );

      if (rows.length === 0) {
        return res.status(403).json({
          success: false,
          message: "Forbidden: insufficient permissions",
        });
      }

      next();
    } catch (error) {
      console.error("Permission check error:", error);
      return res.status(500).json({
        success: false,
        message: "Internal server error",
      });
    }
  };
};

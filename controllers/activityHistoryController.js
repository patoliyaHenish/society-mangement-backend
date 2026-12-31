import { handleServerError } from "../utils/erroHandler.js";
import pool from "../config/db.js";

const parsePositiveInt = (value) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

const resolveSocietyScope = async (req) => {
  const userId = req.user?.userId ?? req.user?.id;
  if (!userId) return { error: { status: 401, message: "Not authenticated" } };

  const [userRows] = await pool.query(
    `SELECT u.id, u.society_id, r.roleName
     FROM users u
     LEFT JOIN roles r ON u.role_id = r.id
     WHERE u.id = ? AND u.deleted_at IS NULL
     LIMIT 1`,
    [userId]
  );

  if (userRows.length === 0) {
    return { error: { status: 401, message: "Authenticated user not found" } };
  }

  const user = userRows[0];
  const isSuperAdmin = user.roleName === "super_admin";
  const requestedSocietyId = parsePositiveInt(req.query?.society_id);
  const societyId = isSuperAdmin && requestedSocietyId ? requestedSocietyId : user.society_id;

  if (!societyId && !isSuperAdmin) {
    return { error: { status: 403, message: "Forbidden: user is not associated with any society" } };
  }

  return { societyId: societyId || null, isSuperAdmin };
};

export const getActivityHistory = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ message: scope.error.message });
    }

    const page = Math.max(1, parsePositiveInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parsePositiveInt(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    const search = String(req.query.search || "").trim();
    const moduleFilter = String(req.query.module || "").trim();
    const activityType = String(req.query.activity_type || "").trim();
    const residentId = parsePositiveInt(req.query.resident_id);
    const propertyId = parsePositiveInt(req.query.property_id);
    const performedBy = parsePositiveInt(req.query.performed_by);
    const startDate = String(req.query.start_date || "").trim();
    const endDate = String(req.query.end_date || "").trim();

    const conditions = ["1=1"];
    const params = [];

    if (scope.societyId) {
      conditions.push("ral.society_id = ?");
      params.push(scope.societyId);
    }
    if (moduleFilter) {
      conditions.push("ral.entity_type = ?");
      params.push(moduleFilter);
    }
    if (activityType) {
      conditions.push("ral.activity_type = ?");
      params.push(activityType);
    }
    if (residentId) {
      conditions.push("ral.resident_id = ?");
      params.push(residentId);
    }
    if (propertyId) {
      conditions.push("ral.property_id = ?");
      params.push(propertyId);
    }
    if (performedBy) {
      conditions.push("ral.performed_by = ?");
      params.push(performedBy);
    }
    if (startDate) {
      conditions.push("DATE(ral.created_at) >= ?");
      params.push(startDate);
    }
    if (endDate) {
      conditions.push("DATE(ral.created_at) <= ?");
      params.push(endDate);
    }
    if (search) {
      const like = `%${search}%`;
      conditions.push(
        "(ral.description LIKE ? OR ral.activity_type LIKE ? OR r.name LIKE ? OR p.property_number LIKE ? OR u.fullName LIKE ?)"
      );
      params.push(like, like, like, like, like);
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM audit_logs ral
       LEFT JOIN residents r ON ral.resident_id = r.id
       LEFT JOIN properties p ON ral.property_id = p.id
       LEFT JOIN users u ON ral.performed_by = u.id
       ${whereClause}`,
      params
    );
    const total = Number(countRows[0]?.total || 0);

    const [rows] = await pool.query(
      `SELECT
        ral.id,
        ral.society_id,
        ral.resident_id,
        ral.property_id,
        ral.activity_type,
        ral.entity_type,
        ral.entity_id,
        ral.description,
        ral.performed_by,
        ral.created_at,
        r.name AS resident_name,
        r.resident_code,
        p.property_number,
        u.fullName AS performed_by_name,
        u.email AS performed_by_email
       FROM audit_logs ral
       LEFT JOIN residents r ON ral.resident_id = r.id
       LEFT JOIN properties p ON ral.property_id = p.id
       LEFT JOIN users u ON ral.performed_by = u.id
       ${whereClause}
       ORDER BY ral.created_at DESC, ral.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return res.json({
      data: rows,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    console.error("getActivityHistory error:", error);
    return handleServerError(res, error, "Failed to fetch activity history", 500, req);
  }
};

export const getActivityById = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ message: scope.error.message });
    }

    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ message: "Invalid activity ID" });
    }

    const conditions = ["ral.id = ?"];
    const params = [id];
    if (scope.societyId) {
      conditions.push("ral.society_id = ?");
      params.push(scope.societyId);
    }

    const [rows] = await pool.query(
      `SELECT
        ral.*,
        r.name AS resident_name,
        r.resident_code,
        p.property_number,
        u.fullName AS performed_by_name,
        u.email AS performed_by_email
       FROM audit_logs ral
       LEFT JOIN residents r ON ral.resident_id = r.id
       LEFT JOIN properties p ON ral.property_id = p.id
       LEFT JOIN users u ON ral.performed_by = u.id
       WHERE ${conditions.join(" AND ")}
       LIMIT 1`,
      params
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "Activity record not found" });
    }

    return res.json({ data: rows[0] });
  } catch (error) {
    console.error("getActivityById error:", error);
    return handleServerError(res, error, "Failed to fetch activity details", 500, req);
  }
};

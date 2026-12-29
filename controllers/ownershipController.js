import pool from "../config/db.js";
import {
  assignPropertyOwner,
  endPropertyOwnership,
  transferPropertyOwnership,
  updatePropertyOwnership,
} from "./residentController.js";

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
  const requestedSocietyId = parsePositiveInt(req.query?.society_id ?? req.body?.society_id);
  const societyId = isSuperAdmin && requestedSocietyId ? requestedSocietyId : user.society_id;

  if (!societyId && !isSuperAdmin) {
    return { error: { status: 403, message: "Forbidden: user is not associated with any society" } };
  }

  return { societyId: societyId || null, isSuperAdmin };
};

export const getOwnerships = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ message: scope.error.message });
    }

    const page = Math.max(1, parsePositiveInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parsePositiveInt(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    const search = String(req.query.search || "").trim();
    const structureId = parsePositiveInt(req.query.structure_id);
    const propertyId = parsePositiveInt(req.query.property_id);
    const ownershipType = String(req.query.ownership_type || "").trim();
    const status = String(req.query.status || "").trim();
    const startDate = String(req.query.start_date || "").trim();
    const endDate = String(req.query.end_date || "").trim();

    const conditions = ["1=1"];
    const params = [];

    if (scope.societyId) {
      conditions.push("p.society_id = ?");
      params.push(scope.societyId);
    }
    if (structureId) {
      conditions.push("p.structure_id = ?");
      params.push(structureId);
    }
    if (propertyId) {
      conditions.push("po.property_id = ?");
      params.push(propertyId);
    }
    if (ownershipType) {
      conditions.push("po.ownership_type = ?");
      params.push(ownershipType);
    }
    if (status) {
      conditions.push("po.status = ?");
      params.push(status);
    }
    if (startDate) {
      conditions.push("po.start_date >= ?");
      params.push(startDate);
    }
    if (endDate) {
      conditions.push("(po.end_date IS NOT NULL AND po.end_date <= ?)");
      params.push(endDate);
    }
    if (search) {
      const like = `%${search}%`;
      conditions.push("(TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) LIKE ? OR r.mobile LIKE ? OR p.property_number LIKE ?)");
      params.push(like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM property_owners po
       INNER JOIN properties p ON po.property_id = p.id
       INNER JOIN residents r ON po.resident_id = r.id
       ${whereClause}`,
      params
    );
    const total = Number(countRows[0]?.total || 0);

    const [rows] = await pool.query(
      `SELECT
        po.id,
        po.property_id,
        po.resident_id,
        po.ownership_type,
        po.ownership_percentage,
        po.start_date,
        po.end_date,
        po.status,
        po.notes,
        po.created_at,
        po.updated_at,
        p.property_number,
        p.property_type,
        p.society_id,
        p.structure_id,
        ss.name AS structure_name,
        s.name AS society_name,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS resident_name,
        r.mobile AS resident_mobile,
        r.email AS resident_email,
        r.resident_code
       FROM property_owners po
       INNER JOIN properties p ON po.property_id = p.id
       LEFT JOIN society_structures ss ON p.structure_id = ss.id
       LEFT JOIN societies s ON p.society_id = s.id
       INNER JOIN residents r ON po.resident_id = r.id
       ${whereClause}
       ORDER BY po.created_at DESC, po.id DESC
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
    console.error("getOwnerships error:", error);
    return res.status(500).json({ message: "Failed to fetch ownership records" });
  }
};

export const getOwnershipById = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ message: scope.error.message });
    }

    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ message: "Invalid ownership ID" });
    }

    const conditions = ["po.id = ?"];
    const params = [id];
    if (scope.societyId) {
      conditions.push("p.society_id = ?");
      params.push(scope.societyId);
    }

    const [rows] = await pool.query(
      `SELECT
        po.*,
        p.property_number,
        p.property_type,
        p.society_id,
        p.structure_id,
        ss.name AS structure_name,
        s.name AS society_name,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS resident_name,
        r.mobile AS resident_mobile,
        r.email AS resident_email,
        r.resident_code
       FROM property_owners po
       INNER JOIN properties p ON po.property_id = p.id
       LEFT JOIN society_structures ss ON p.structure_id = ss.id
       LEFT JOIN societies s ON p.society_id = s.id
       INNER JOIN residents r ON po.resident_id = r.id
       WHERE ${conditions.join(" AND ")}
       LIMIT 1`,
      params
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "Ownership record not found" });
    }

    const record = rows[0];
    const [history] = await pool.query(
      `SELECT
        po.id,
        po.resident_id,
        po.ownership_type,
        po.ownership_percentage,
        po.start_date,
        po.end_date,
        po.status,
        po.notes,
        po.created_at,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS resident_name,
        r.mobile AS resident_mobile,
        r.resident_code
       FROM property_owners po
       INNER JOIN residents r ON po.resident_id = r.id
       WHERE po.property_id = ?
       ORDER BY po.start_date DESC, po.id DESC`,
      [record.property_id]
    );

    return res.json({ data: record, history });
  } catch (error) {
    console.error("getOwnershipById error:", error);
    return res.status(500).json({ message: "Failed to fetch ownership details" });
  }
};

export const deleteOwnership = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ message: scope.error.message });
    }

    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ message: "Invalid ownership ID" });
    }

    const conditions = ["po.id = ?"];
    const params = [id];
    if (scope.societyId) {
      conditions.push("p.society_id = ?");
      params.push(scope.societyId);
    }

    const [rows] = await pool.query(
      `SELECT po.id
       FROM property_owners po
       INNER JOIN properties p ON po.property_id = p.id
       WHERE ${conditions.join(" AND ")}
       LIMIT 1`,
      params
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "Ownership record not found" });
    }

    await pool.query("DELETE FROM property_owners WHERE id = ?", [id]);
    return res.json({ message: "Ownership record deleted" });
  } catch (error) {
    console.error("deleteOwnership error:", error);
    return res.status(500).json({ message: "Failed to delete ownership record" });
  }
};

export {
  assignPropertyOwner,
  updatePropertyOwnership,
  endPropertyOwnership,
  transferPropertyOwnership,
};

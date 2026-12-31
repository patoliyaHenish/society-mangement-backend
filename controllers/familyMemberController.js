import { handleServerError } from "../utils/erroHandler.js";
import pool from "../config/db.js";
import {
  addPropertyFamilyMember,
  changeFamilyMemberStatus,
  updatePropertyFamilyMember,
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

export const getFamilyMembers = async (req, res) => {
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
    const relationship = String(req.query.relationship || "").trim();
    const status = String(req.query.status || "").trim();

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
      conditions.push("pfm.property_id = ?");
      params.push(propertyId);
    }
    if (relationship) {
      conditions.push("pfm.relationship = ?");
      params.push(relationship);
    }
    if (status) {
      conditions.push("pfm.status = ?");
      params.push(status);
    }
    if (search) {
      const like = `%${search}%`;
      conditions.push(
        "(r.name LIKE ? OR r.mobile LIKE ? OR p.property_number LIKE ? OR rel.name LIKE ?)"
      );
      params.push(like, like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM property_family_members pfm
       INNER JOIN properties p ON pfm.property_id = p.id
       INNER JOIN residents r ON pfm.resident_id = r.id
       LEFT JOIN residents rel ON pfm.related_to_resident_id = rel.id
       ${whereClause}`,
      params
    );
    const total = Number(countRows[0]?.total || 0);

    const [rows] = await pool.query(
      `SELECT
        pfm.*,
        p.property_number,
        p.property_type,
        p.society_id,
        p.structure_id,
        ss.name AS structure_name,
        s.name AS society_name,
        r.name AS resident_name,
        r.mobile AS resident_mobile,
        r.email AS resident_email,
        r.resident_code,
        rel.name AS related_to_name,
        rel.mobile AS related_to_mobile
       FROM property_family_members pfm
       INNER JOIN properties p ON pfm.property_id = p.id
       LEFT JOIN society_structures ss ON p.structure_id = ss.id
       LEFT JOIN societies s ON p.society_id = s.id
       INNER JOIN residents r ON pfm.resident_id = r.id
       LEFT JOIN residents rel ON pfm.related_to_resident_id = rel.id
       ${whereClause}
       ORDER BY pfm.created_at DESC, pfm.id DESC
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
    console.error("getFamilyMembers error:", error);
    return handleServerError(res, error, "Failed to fetch family members", 500, req);
  }
};

export const getFamilyMemberById = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ message: scope.error.message });
    }

    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ message: "Invalid family member ID" });
    }

    const conditions = ["pfm.id = ?"];
    const params = [id];
    if (scope.societyId) {
      conditions.push("p.society_id = ?");
      params.push(scope.societyId);
    }

    const [rows] = await pool.query(
      `SELECT
        pfm.*,
        p.property_number,
        p.property_type,
        p.society_id,
        p.structure_id,
        ss.name AS structure_name,
        s.name AS society_name,
        r.name AS resident_name,
        r.mobile AS resident_mobile,
        r.email AS resident_email,
        r.resident_code,
        rel.name AS related_to_name,
        rel.mobile AS related_to_mobile
       FROM property_family_members pfm
       INNER JOIN properties p ON pfm.property_id = p.id
       LEFT JOIN society_structures ss ON p.structure_id = ss.id
       LEFT JOIN societies s ON p.society_id = s.id
       INNER JOIN residents r ON pfm.resident_id = r.id
       LEFT JOIN residents rel ON pfm.related_to_resident_id = rel.id
       WHERE ${conditions.join(" AND ")}
       LIMIT 1`,
      params
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "Family member record not found" });
    }

    return res.json({ data: rows[0] });
  } catch (error) {
    console.error("getFamilyMemberById error:", error);
    return handleServerError(res, error, "Failed to fetch family member details", 500, req);
  }
};

export {
  addPropertyFamilyMember,
  updatePropertyFamilyMember,
  changeFamilyMemberStatus,
};

import { handleServerError } from "../utils/erroHandler.js";
import pool from "../config/db.js";
import {
  assignPropertyTenant,
  changeTenancyStatus,
  renewOrTerminateTenant,
  updatePropertyTenant,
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

export const getTenants = async (req, res) => {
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
    const floorId = parsePositiveInt(req.query.floor_id);
    const occupancyScope = String(req.query.occupancy_scope || "").trim();
    const tenancyStatus = String(req.query.status || req.query.tenancy_status || "").trim();
    const tenantType = String(req.query.tenant_type || "").trim();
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
      conditions.push("pt.property_id = ?");
      params.push(propertyId);
    }
    if (floorId) {
      conditions.push("pt.floor_id = ?");
      params.push(floorId);
    }
    if (occupancyScope === "whole_property") {
      conditions.push("pt.floor_id IS NULL");
    } else if (occupancyScope === "floor") {
      conditions.push("pt.floor_id IS NOT NULL");
    }
    if (tenancyStatus) {
      conditions.push("pt.status = ?");
      params.push(tenancyStatus);
    }
    if (tenantType) {
      conditions.push("pt.tenant_type = ?");
      params.push(tenantType);
    }
    if (startDate) {
      conditions.push("pt.start_date >= ?");
      params.push(startDate);
    }
    if (endDate) {
      conditions.push("(pt.end_date IS NOT NULL AND pt.end_date <= ?)");
      params.push(endDate);
    }
    if (search) {
      const like = `%${search}%`;
      conditions.push(
        "(TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) LIKE ? OR r.mobile LIKE ? OR p.property_number LIKE ?)"
      );
      params.push(like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM property_tenants pt
       INNER JOIN properties p ON pt.property_id = p.id
       INNER JOIN residents r ON pt.resident_id = r.id
       ${whereClause}`,
      params
    );
    const total = Number(countRows[0]?.total || 0);

    const [rows] = await pool.query(
      `SELECT
        pt.*,
        pf.floor_name,
        pf.floor_number,
        pf.status AS floor_status,
        CASE WHEN pt.floor_id IS NULL THEN 'whole_property' ELSE 'floor' END AS occupancy_scope,
        p.property_number,
        p.property_type,
        p.society_id,
        p.structure_id,
        ss.name AS structure_name,
        s.name AS society_name,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS tenant_name,
        r.mobile AS tenant_mobile,
        r.email AS tenant_email,
        r.resident_code,
        TRIM(CONCAT_WS(' ', owr.first_name, NULLIF(owr.last_name, ''))) AS owner_name,
        owr.mobile AS owner_mobile
       FROM property_tenants pt
       INNER JOIN properties p ON pt.property_id = p.id
       LEFT JOIN property_floors pf ON pt.floor_id = pf.id
       LEFT JOIN society_structures ss ON p.structure_id = ss.id
       LEFT JOIN societies s ON p.society_id = s.id
       INNER JOIN residents r ON pt.resident_id = r.id
       LEFT JOIN residents owr ON pt.owner_resident_id = owr.id
       ${whereClause}
       ORDER BY pt.created_at DESC, pt.id DESC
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
    console.error("getTenants error:", error);
    return handleServerError(res, error, "Failed to fetch tenant records", 500, req);
  }
};

export const getTenantById = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ message: scope.error.message });
    }

    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ message: "Invalid tenant ID" });
    }

    const conditions = ["pt.id = ?"];
    const params = [id];
    if (scope.societyId) {
      conditions.push("p.society_id = ?");
      params.push(scope.societyId);
    }

    const [rows] = await pool.query(
      `SELECT
        pt.*,
        pf.floor_name,
        pf.floor_number,
        pf.status AS floor_status,
        CASE WHEN pt.floor_id IS NULL THEN 'whole_property' ELSE 'floor' END AS occupancy_scope,
        p.property_number,
        p.property_type,
        p.society_id,
        p.structure_id,
        ss.name AS structure_name,
        s.name AS society_name,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS tenant_name,
        r.mobile AS tenant_mobile,
        r.email AS tenant_email,
        r.resident_code,
        TRIM(CONCAT_WS(' ', owr.first_name, NULLIF(owr.last_name, ''))) AS owner_name,
        owr.mobile AS owner_mobile
       FROM property_tenants pt
       INNER JOIN properties p ON pt.property_id = p.id
       LEFT JOIN property_floors pf ON pt.floor_id = pf.id
       LEFT JOIN society_structures ss ON p.structure_id = ss.id
       LEFT JOIN societies s ON p.society_id = s.id
       INNER JOIN residents r ON pt.resident_id = r.id
       LEFT JOIN residents owr ON pt.owner_resident_id = owr.id
       WHERE ${conditions.join(" AND ")}
       LIMIT 1`,
      params
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "Tenant record not found" });
    }

    const record = rows[0];
    const [history] = await pool.query(
      `SELECT
        pt.*,
        pf.floor_name,
        pf.floor_number,
        CASE WHEN pt.floor_id IS NULL THEN 'whole_property' ELSE 'floor' END AS occupancy_scope,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS tenant_name,
        r.mobile AS tenant_mobile,
        r.resident_code
       FROM property_tenants pt
       LEFT JOIN property_floors pf ON pt.floor_id = pf.id
       INNER JOIN residents r ON pt.resident_id = r.id
       WHERE pt.property_id = ?
       ORDER BY pt.start_date DESC, pt.id DESC`,
      [record.property_id]
    );

    return res.json({ data: record, history });
  } catch (error) {
    console.error("getTenantById error:", error);
    return handleServerError(res, error, "Failed to fetch tenant details", 500, req);
  }
};

export {
  assignPropertyTenant,
  updatePropertyTenant,
  renewOrTerminateTenant,
  changeTenancyStatus,
};

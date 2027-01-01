import { handleServerError } from "../utils/erroHandler.js";
import ExcelJS from "exceljs";
import pool from "../config/db.js";
import { RESIDENT_STATUSES, recordStatusHistory, logAudit } from "../utils/statusHistory.js";

const parsePositiveInt = (value) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
};

const resolveActiveSocietyContext = async (req) => {
  const userId = req.user?.userId ?? req.user?.id;
  if (!userId) {
    return { error: { status: 401, message: "Not authenticated" } };
  }

  const [userRows] = await pool.query(
    `SELECT u.id, u.society_id, u.status, r.roleName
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
  const requestedSocietyId = parsePositiveInt(
    req.body?.society_id ?? req.query?.society_id
  );
  const targetSocietyId =
    isSuperAdmin && requestedSocietyId ? requestedSocietyId : user.society_id;

  if (!targetSocietyId) {
    if (isSuperAdmin) {
      return { societyId: null, isSuperAdmin: true };
    }
    return {
      error: {
        status: 403,
        message: "Forbidden: user is not associated with any society",
      },
    };
  }

  const [societyRows] = await pool.query(
    "SELECT id, status FROM societies WHERE id = ? AND deleted_at IS NULL LIMIT 1",
    [targetSocietyId]
  );

  if (societyRows.length === 0) {
    return { error: { status: 404, message: "Society not found" } };
  }

  if (societyRows[0].status !== "active") {
    return {
      error: { status: 403, message: "Forbidden: society is not active" },
    };
  }

  return { societyId: societyRows[0].id, isSuperAdmin };
};

export const getResidents = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    const showArchived =
      req.query.archived === "true" || req.query.show_deleted === "true";
    const deletedCondition = showArchived
      ? "r.deleted_at IS NOT NULL"
      : "r.deleted_at IS NULL";
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const offset = (page - 1) * limit;

    const baseUnion = `
      SELECT
        CONCAT('owner-', po.id) AS row_key,
        r.id,
        r.society_id,
        s.name AS society_name,
        s.theme_color AS society_color,
        s.society_code,
        r.first_name,
        r.last_name,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS name,
        r.mobile,
        r.wp_number,
        r.email,
        r.move_in_date,
        r.notes,
        r.status_reason,
        r.status,
        r.status_updated_at,
        r.created_by,
        (SELECT cu.name FROM users cu WHERE cu.id = r.created_by LIMIT 1) AS created_by_name,
        r.updated_by,
        (SELECT uu.name FROM users uu WHERE uu.id = r.updated_by LIMIT 1) AS updated_by_name,
        r.created_at,
        r.updated_at,
        r.deleted_at,
        r.deleted_by,
        (SELECT du.name FROM users du WHERE du.id = r.deleted_by LIMIT 1) AS deleted_by_name,
        p.id AS property_id,
        p.property_number,
        p.property_type,
        p.structure_id,
        IF(po.ownership_type = 'primary', 'primary_owner', 'co_owner') AS resident_type,
        po.ownership_type,
        po.ownership_percentage,
        NULL AS relationship,
        NULL AS tenancy_status,
        po.status AS relation_status
      FROM property_owners po
      INNER JOIN residents r ON po.resident_id = r.id AND ${deletedCondition}
      INNER JOIN societies s ON r.society_id = s.id
      INNER JOIN properties p ON po.property_id = p.id

      UNION ALL

      SELECT
        CONCAT('tenant-', pt.id) AS row_key,
        r.id,
        r.society_id,
        s.name AS society_name,
        s.theme_color AS society_color,
        s.society_code,
        r.first_name,
        r.last_name,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS name,
        r.mobile,
        r.wp_number,
        r.email,
        r.move_in_date,
        r.notes,
        r.status_reason,
        r.status,
        r.status_updated_at,
        r.created_by,
        (SELECT cu.name FROM users cu WHERE cu.id = r.created_by LIMIT 1) AS created_by_name,
        r.updated_by,
        (SELECT uu.name FROM users uu WHERE uu.id = r.updated_by LIMIT 1) AS updated_by_name,
        r.created_at,
        r.updated_at,
        r.deleted_at,
        r.deleted_by,
        (SELECT du.name FROM users du WHERE du.id = r.deleted_by LIMIT 1) AS deleted_by_name,
        p.id AS property_id,
        p.property_number,
        p.property_type,
        p.structure_id,
        'tenant' AS resident_type,
        NULL AS ownership_type,
        NULL AS ownership_percentage,
        NULL AS relationship,
        pt.status AS tenancy_status,
        pt.status AS relation_status
      FROM property_tenants pt
      INNER JOIN residents r ON pt.resident_id = r.id AND ${deletedCondition}
      INNER JOIN societies s ON r.society_id = s.id
      INNER JOIN properties p ON pt.property_id = p.id

      UNION ALL

      SELECT
        CONCAT('family-', pfm.id) AS row_key,
        r.id,
        r.society_id,
        s.name AS society_name,
        s.theme_color AS society_color,
        s.society_code,
        r.first_name,
        r.last_name,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS name,
        r.mobile,
        r.wp_number,
        r.email,
        r.move_in_date,
        r.notes,
        r.status_reason,
        r.status,
        r.status_updated_at,
        r.created_by,
        (SELECT cu.name FROM users cu WHERE cu.id = r.created_by LIMIT 1) AS created_by_name,
        r.updated_by,
        (SELECT uu.name FROM users uu WHERE uu.id = r.updated_by LIMIT 1) AS updated_by_name,
        r.created_at,
        r.updated_at,
        r.deleted_at,
        r.deleted_by,
        (SELECT du.name FROM users du WHERE du.id = r.deleted_by LIMIT 1) AS deleted_by_name,
        p.id AS property_id,
        p.property_number,
        p.property_type,
        p.structure_id,
        'family_member' AS resident_type,
        NULL AS ownership_type,
        NULL AS ownership_percentage,
        pfm.relationship,
        NULL AS tenancy_status,
        'active' AS relation_status
      FROM property_family_members pfm
      INNER JOIN residents r ON pfm.resident_id = r.id AND ${deletedCondition}
      INNER JOIN societies s ON r.society_id = s.id
      INNER JOIN properties p ON pfm.property_id = p.id

      UNION ALL

      SELECT
        CONCAT('resident-', r.id) AS row_key,
        r.id,
        r.society_id,
        s.name AS society_name,
        s.theme_color AS society_color,
        s.society_code,
        r.first_name,
        r.last_name,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS name,
        r.mobile,
        r.wp_number,
        r.email,
        r.move_in_date,
        r.notes,
        r.status_reason,
        r.status,
        r.status_updated_at,
        r.created_by,
        (SELECT cu.name FROM users cu WHERE cu.id = r.created_by LIMIT 1) AS created_by_name,
        r.updated_by,
        (SELECT uu.name FROM users uu WHERE uu.id = r.updated_by LIMIT 1) AS updated_by_name,
        r.created_at,
        r.updated_at,
        r.deleted_at,
        r.deleted_by,
        (SELECT du.name FROM users du WHERE du.id = r.deleted_by LIMIT 1) AS deleted_by_name,
        NULL AS property_id,
        NULL AS property_number,
        NULL AS property_type,
        NULL AS structure_id,
        NULL AS resident_type,
        NULL AS ownership_type,
        NULL AS ownership_percentage,
        NULL AS relationship,
        NULL AS tenancy_status,
        NULL AS relation_status
      FROM residents r
      INNER JOIN societies s ON r.society_id = s.id
      WHERE ${deletedCondition}
        AND NOT EXISTS (SELECT 1 FROM property_owners po WHERE po.resident_id = r.id)
        AND NOT EXISTS (SELECT 1 FROM property_tenants pt WHERE pt.resident_id = r.id)
        AND NOT EXISTS (SELECT 1 FROM property_family_members pfm WHERE pfm.resident_id = r.id)
    `;

    const conditions = [];
    const params = [];

    if (societyId) {
      conditions.push("t.society_id = ?");
      params.push(societyId);
    }

    if (req.query.society_name && String(req.query.society_name).trim()) {
      conditions.push("t.society_name LIKE ?");
      params.push(`%${String(req.query.society_name).trim()}%`);
    }

    if (req.query.society_code && String(req.query.society_code).trim()) {
      conditions.push("t.society_code LIKE ?");
      params.push(`%${String(req.query.society_code).trim()}%`);
    }

    if (req.query.status && String(req.query.status).trim()) {
      conditions.push("t.status = ?");
      params.push(String(req.query.status).trim());
    }

    if (req.query.search && String(req.query.search).trim()) {
      const q = `%${String(req.query.search).trim()}%`;
      conditions.push(
        "(t.name LIKE ? OR t.mobile LIKE ? OR t.email LIKE ? OR t.property_number LIKE ?)"
      );
      params.push(q, q, q, q);
    }

    if (req.query.first_name && String(req.query.first_name).trim()) {
      conditions.push("t.first_name LIKE ?");
      params.push(`%${String(req.query.first_name).trim()}%`);
    }
    if (req.query.last_name && String(req.query.last_name).trim()) {
      conditions.push("t.last_name LIKE ?");
      params.push(`%${String(req.query.last_name).trim()}%`);
    }
    if (req.query.name && String(req.query.name).trim()) {
      conditions.push("t.name LIKE ?");
      params.push(`%${String(req.query.name).trim()}%`);
    }
    if (req.query.email && String(req.query.email).trim()) {
      conditions.push("t.email LIKE ?");
      params.push(`%${String(req.query.email).trim()}%`);
    }
    if (req.query.mobile && String(req.query.mobile).trim()) {
      conditions.push("t.mobile LIKE ?");
      params.push(`%${String(req.query.mobile).trim()}%`);
    }
    if (req.query.created_at && String(req.query.created_at).trim()) {
      conditions.push("DATE(t.created_at) = ?");
      params.push(String(req.query.created_at).trim());
    }
    if (req.query.deleted_at && String(req.query.deleted_at).trim()) {
      conditions.push("DATE(t.deleted_at) = ?");
      params.push(String(req.query.deleted_at).trim());
    }
    if (req.query.wp_number && String(req.query.wp_number).trim()) {
      conditions.push("t.wp_number LIKE ?");
      params.push(`%${String(req.query.wp_number).trim()}%`);
    }
    if (req.query.status_reason && String(req.query.status_reason).trim()) {
      conditions.push("t.status_reason LIKE ?");
      params.push(`%${String(req.query.status_reason).trim()}%`);
    }
    if (req.query.notes && String(req.query.notes).trim()) {
      conditions.push("t.notes LIKE ?");
      params.push(`%${String(req.query.notes).trim()}%`);
    }
    if (req.query.deleted_by && String(req.query.deleted_by).trim()) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users du WHERE du.id = t.deleted_by AND du.name LIKE ?)"
      );
      params.push(`%${String(req.query.deleted_by).trim()}%`);
    }
    if (req.query.updated_at && String(req.query.updated_at).trim()) {
      conditions.push("DATE(t.updated_at) = ?");
      params.push(String(req.query.updated_at).trim());
    }
    if (req.query.status_updated_at && String(req.query.status_updated_at).trim()) {
      conditions.push("DATE(t.status_updated_at) = ?");
      params.push(String(req.query.status_updated_at).trim());
    }
    if (req.query.created_by && String(req.query.created_by).trim()) {
      conditions.push("t.created_by_name LIKE ?");
      params.push(`%${String(req.query.created_by).trim()}%`);
    }
    if (req.query.updated_by && String(req.query.updated_by).trim()) {
      conditions.push("t.updated_by_name LIKE ?");
      params.push(`%${String(req.query.updated_by).trim()}%`);
    }
    if (req.query.move_in_date && String(req.query.move_in_date).trim()) {
      conditions.push("DATE(t.move_in_date) = ?");
      params.push(String(req.query.move_in_date).trim());
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total FROM (${baseUnion}) AS t ${whereClause}`,
      params
    );
    const total = countRows[0]?.total || 0;

    const [rows] = await pool.query(
      `SELECT * FROM (${baseUnion}) AS t
       ${whereClause}
       ORDER BY t.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return res.json({
      success: true,
      data: rows,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    console.error("Get residents error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const getPropertyResidentsOptions = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const propertyId = parsePositiveInt(req.params.propertyId);
    if (!propertyId) {
      return res.status(400).json({
        success: false,
        message: "Invalid property ID",
      });
    }

    const [rows] = await pool.query(
      `SELECT DISTINCT r.id, r.name, r.mobile
       FROM residents r
       WHERE r.id IN (
         SELECT resident_id FROM property_owners WHERE property_id = ? AND status = 'active'
         UNION
         SELECT resident_id FROM property_tenants WHERE property_id = ? AND status = 'active'
       )
       ORDER BY r.name ASC`,
      [propertyId, propertyId]
    );

    return res.json({
      success: true,
      data: rows,
    });
  } catch (error) {
    console.error("Get property residents options error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const getResidentById = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const residentId = parsePositiveInt(req.params.id);
    if (!residentId) {
      return res.status(400).json({
        success: false,
        message: "Invalid resident ID",
      });
    }

    const { societyId, isSuperAdmin } = ctx;
    const [rows] =
      isSuperAdmin && !societyId
        ? await pool.query(
            `SELECT r.*, s.name AS society_name, s.society_code, s.theme_color AS society_color, su.name AS status_updated_by_name, du.name AS deleted_by_name, cu.name AS created_by_name, uu.name AS updated_by_name
             FROM residents r
             LEFT JOIN societies s ON r.society_id = s.id
             LEFT JOIN users su ON r.status_updated_by = su.id
             LEFT JOIN users du ON r.deleted_by = du.id
             LEFT JOIN users cu ON r.created_by = cu.id
             LEFT JOIN users uu ON r.updated_by = uu.id
             WHERE r.id = ? LIMIT 1`,
          [residentId]
        )
        : await pool.query(
            `SELECT r.*, s.name AS society_name, s.society_code, s.theme_color AS society_color, su.name AS status_updated_by_name, du.name AS deleted_by_name, cu.name AS created_by_name, uu.name AS updated_by_name
             FROM residents r
             LEFT JOIN societies s ON r.society_id = s.id
             LEFT JOIN users su ON r.status_updated_by = su.id
             LEFT JOIN users du ON r.deleted_by = du.id
             LEFT JOIN users cu ON r.created_by = cu.id
             LEFT JOIN users uu ON r.updated_by = uu.id
             WHERE r.id = ? AND r.society_id = ? LIMIT 1`,
          [residentId, societyId]
        );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Resident not found",
      });
    }

    return res.json({
      success: true,
      data: rows[0],
    });
  } catch (error) {
    console.error("Get resident by ID error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const createResident = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    if (!societyId) {
      return res.status(400).json({
        success: false,
        message: "Society is required",
      });
    }

    const {
      existing_resident_id = null,
      name,
      mobile,
      email = null,
      residential_address = null,
      move_in_date = null,
      notes = null,
      status = "active",
      property_id = null,
      resident_type = null,
      ownership_percentage = 100,
      start_date = null,
      end_date = null,
      monthly_rent = null,
      agreement_file = null,
      relationship = "other",
      related_to_resident_id = null,
    } = req.body;

    await conn.beginTransaction();

    let residentId = parsePositiveInt(existing_resident_id);
    if (!residentId) {
      if (!name || !String(name).trim() || !mobile || !String(mobile).trim()) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: "Name and mobile are required",
        });
      }

      const [dupRows] = await conn.query(
        "SELECT id, deleted_at, is_deleted FROM residents WHERE society_id = ? AND mobile = ? LIMIT 1",
        [societyId, String(mobile).trim()]
      );
      if (dupRows.length > 0) {
        await conn.rollback();
        const isDeleted = Boolean(dupRows[0].deleted_at || dupRows[0].is_deleted);
        return res.status(409).json({
          success: false,
          message: isDeleted
            ? "A resident with this mobile number already exists in this society (in deleted records). You can restore it from Show Deleted."
            : "A resident with this mobile number already exists in this society",
        });
      }

      const firstNameVal = String(req.body.first_name || "").trim() || String(name || "").trim().split(/\s+/)[0] || "";
      const lastNameVal = req.body.last_name !== undefined
        ? (String(req.body.last_name || "").trim() || null)
        : (String(name || "").trim().split(/\s+/).slice(1).join(" ") || null);

      const [result] = await conn.query(
        `INSERT INTO residents (society_id, first_name, last_name, mobile, wp_number, email, move_in_date, notes, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          societyId,
          firstNameVal,
          lastNameVal,
          String(mobile).trim(),
          req.body.wp_number ? String(req.body.wp_number).trim() : null,
          email ? String(email).trim() : null,
          move_in_date || null,
          notes ? String(notes).trim() : null,
          status === "inactive" ? "inactive" : "active",
          req.user?.userId ?? req.user?.id ?? null,
        ]
      );
      residentId = result.insertId;
      const generatedCode = `RES-${String(residentId).padStart(4, "0")}`;
      await conn.query(
        "UPDATE residents SET resident_code = ? WHERE id = ? AND (resident_code IS NULL OR resident_code = '')",
        [generatedCode, residentId]
      );
    }

    const propId = parsePositiveInt(property_id);
    if (propId && resident_type) {
      if (resident_type === "primary_owner" || resident_type === "co_owner") {
        const ownershipType =
          resident_type === "primary_owner" ? "primary" : "co_owner";
        const pct = Number(ownership_percentage ?? 100);
        if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
          await conn.rollback();
          return res.status(400).json({
            success: false,
            message: "Ownership share must be between 0 and 100",
          });
        }

        const [activeOwners] = await conn.query(
          `SELECT id, resident_id, ownership_type, ownership_percentage
           FROM property_owners
           WHERE society_id = ? AND property_id = ? AND status = 'active'`,
          [societyId, propId]
        );

        if (activeOwners.some((o) => o.resident_id === residentId)) {
          await conn.rollback();
          return res.status(409).json({
            success: false,
            message:
              "This resident is already an active owner of this property",
          });
        }

        if (
          ownershipType === "primary" &&
          activeOwners.some((o) => o.ownership_type === "primary")
        ) {
          await conn.rollback();
          return res.status(409).json({
            success: false,
            message: "This property already has an active primary owner",
          });
        }

        const currentPct = activeOwners.reduce(
          (sum, o) => sum + Number(o.ownership_percentage || 0),
          0
        );
        if (currentPct + pct > 100) {
          await conn.rollback();
          return res.status(400).json({
            success: false,
            message: `Total active ownership share cannot exceed 100% (current: ${currentPct}%)`,
          });
        }

        await conn.query(
          `INSERT INTO property_owners
           (society_id, property_id, resident_id, ownership_type, ownership_percentage, start_date, status)
           VALUES (?, ?, ?, ?, ?, ?, 'active')`,
          [
            societyId,
            propId,
            residentId,
            ownershipType,
            pct,
            start_date || new Date().toISOString().split("T")[0],
          ]
        );
      } else if (resident_type === "tenant") {
        const [activeTenants] = await conn.query(
          `SELECT id FROM property_tenants
           WHERE society_id = ? AND property_id = ? AND status = 'active' LIMIT 1`,
          [societyId, propId]
        );
        if (activeTenants.length > 0) {
          await conn.rollback();
          return res.status(409).json({
            success: false,
            message: "This property already has an active tenancy",
          });
        }

        await conn.query(
          `INSERT INTO property_tenants
           (society_id, property_id, resident_id, start_date, end_date, agreement_file, monthly_rent, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
          [
            societyId,
            propId,
            residentId,
            start_date || new Date().toISOString().split("T")[0],
            end_date || null,
            agreement_file || null,
            monthly_rent || null,
          ]
        );
      } else if (resident_type === "family_member") {
        const relatedId = parsePositiveInt(related_to_resident_id);
        if (!relatedId) {
          await conn.rollback();
          return res.status(400).json({
            success: false,
            message: "Related To resident is required for family members",
          });
        }
        const normalizedRel =
          relationship === "husband" || relationship === "wife"
            ? "spouse"
            : relationship || "other";

        await conn.query(
          `INSERT INTO property_family_members
           (society_id, property_id, resident_id, related_to_resident_id, relationship)
           VALUES (?, ?, ?, ?, ?)`,
          [societyId, propId, residentId, relatedId, normalizedRel]
        );
      }
    }

    await conn.commit();

    const [created] = await pool.query(
      "SELECT * FROM residents WHERE id = ? LIMIT 1",
      [residentId]
    );

    return res.status(201).json({
      success: true,
      message: "Resident saved successfully",
      data: created[0],
    });
  } catch (error) {
    await conn.rollback();
    console.error("Create resident error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  } finally {
    conn.release();
  }
};

export const updateResident = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const residentId = parsePositiveInt(req.params.id);
    if (!residentId) {
      return res.status(400).json({
        success: false,
        message: "Invalid resident ID",
      });
    }

    const { societyId, isSuperAdmin } = ctx;
    const [existingRows] =
      isSuperAdmin && !societyId
        ? await pool.query(
          `SELECT r.*, su.name AS status_updated_by_name, du.name AS deleted_by_name
             FROM residents r
             LEFT JOIN users su ON r.status_updated_by = su.id
             LEFT JOIN users du ON r.deleted_by = du.id
             WHERE r.id = ? LIMIT 1`,
          [residentId]
        )
        : await pool.query(
          `SELECT r.*, su.name AS status_updated_by_name, du.name AS deleted_by_name
             FROM residents r
             LEFT JOIN users su ON r.status_updated_by = su.id
             LEFT JOIN users du ON r.deleted_by = du.id
             WHERE r.id = ? AND r.society_id = ? LIMIT 1`,
          [residentId, societyId]
        );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Resident not found",
      });
    }

    const existing = existingRows[0];
    const nextName =
      req.body.name !== undefined ? String(req.body.name).trim() : existing.name;
    const nextMobile =
      req.body.mobile !== undefined
        ? String(req.body.mobile).trim()
        : existing.mobile;
    const nextEmail =
      req.body.email !== undefined
        ? req.body.email
          ? String(req.body.email).trim()
          : null
        : existing.email;
    const nextAddress =
      req.body.residential_address !== undefined
        ? req.body.residential_address
          ? String(req.body.residential_address).trim()
          : null
        : existing.residential_address;
    const nextMoveIn =
      req.body.move_in_date !== undefined
        ? req.body.move_in_date || null
        : existing.move_in_date;
    const nextNotes =
      req.body.notes !== undefined
        ? req.body.notes
          ? String(req.body.notes).trim()
          : null
        : existing.notes;

    if (nextMobile !== existing.mobile) {
      const [dupRows] = await pool.query(
        "SELECT id, deleted_at, is_deleted FROM residents WHERE society_id = ? AND mobile = ? AND id != ? LIMIT 1",
        [existing.society_id, nextMobile, residentId]
      );
      if (dupRows.length > 0) {
        const isDeleted = Boolean(dupRows[0].deleted_at || dupRows[0].is_deleted);
        return res.status(409).json({
          success: false,
          message: isDeleted
            ? "A resident with this mobile number already exists in this society (in deleted records). You can restore it from Show Deleted."
            : "A resident with this mobile number already exists in this society",
        });
      }
    }

    const nextFirstName =
      req.body.first_name !== undefined
        ? String(req.body.first_name || "").trim()
        : (req.body.name !== undefined
          ? String(req.body.name || "").trim().split(/\s+/)[0] || ""
          : existing.first_name);
    const nextLastName =
      req.body.last_name !== undefined
        ? (String(req.body.last_name || "").trim() || null)
        : (req.body.name !== undefined
          ? (String(req.body.name || "").trim().split(/\s+/).slice(1).join(" ") || null)
          : existing.last_name);

    const nextStatus =
      req.body.status !== undefined &&
        RESIDENT_STATUSES.includes(String(req.body.status).trim())
        ? String(req.body.status).trim()
        : existing.status;
    const statusChanged = nextStatus !== existing.status;
    const statusUpdatedBy = req.user?.userId ?? req.user?.id ?? null;

    await pool.query(
      `UPDATE residents
       SET first_name = ?, last_name = ?, mobile = ?, wp_number = ?, email = ?, move_in_date = ?, notes = ?,
           status = ?, status_updated_at = ${statusChanged ? "CURRENT_TIMESTAMP" : "status_updated_at"},
           status_updated_by = ${statusChanged ? "?" : "status_updated_by"},
           updated_by = ?
       WHERE id = ? AND society_id = ?`,
      [
        nextFirstName,
        nextLastName,
        nextMobile,
        req.body.wp_number !== undefined
          ? req.body.wp_number
            ? String(req.body.wp_number).trim()
            : null
          : existing.wp_number,
        nextEmail,
        nextMoveIn,
        nextNotes,
        nextStatus,
        ...(statusChanged ? [statusUpdatedBy] : []),
        statusUpdatedBy,
        residentId,
        existing.society_id,
      ]
    );

    if (statusChanged) {
      await recordStatusHistory(pool, {
        societyId: existing.society_id,
        entityType: "resident",
        entityId: residentId,
        oldStatus: existing.status,
        newStatus: nextStatus,
        reason: req.body.status_reason ? String(req.body.status_reason).trim() : null,
        effectiveDate: req.body.effective_date ? String(req.body.effective_date).trim() : null,
        changedBy: statusUpdatedBy,
      });
    }

    const [updated] = await pool.query(
      "SELECT * FROM residents WHERE id = ? LIMIT 1",
      [residentId]
    );

    return res.json({
      success: true,
      message: "Resident updated successfully",
      data: updated[0],
    });
  } catch (error) {
    console.error("Update resident error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const updateResidentStatus = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const residentId = parsePositiveInt(req.params.id);
    if (!residentId) {
      return res.status(400).json({
        success: false,
        message: "Invalid resident ID",
      });
    }

    const { status } = req.body;
    if (!["active", "inactive"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be active or inactive",
      });
    }

    const { societyId, isSuperAdmin } = ctx;
    const [existingRows] =
      isSuperAdmin && !societyId
        ? await pool.query(
          `SELECT r.*, su.name AS status_updated_by_name, du.name AS deleted_by_name
             FROM residents r
             LEFT JOIN users su ON r.status_updated_by = su.id
             LEFT JOIN users du ON r.deleted_by = du.id
             WHERE r.id = ? LIMIT 1`,
          [residentId]
        )
        : await pool.query(
          `SELECT r.*, su.name AS status_updated_by_name, du.name AS deleted_by_name
             FROM residents r
             LEFT JOIN users su ON r.status_updated_by = su.id
             LEFT JOIN users du ON r.deleted_by = du.id
             WHERE r.id = ? AND r.society_id = ? LIMIT 1`,
          [residentId, societyId]
        );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Resident not found",
      });
    }

    const statusReason = req.body.status_reason
      ? String(req.body.status_reason).trim()
      : null;
    const effectiveDate = req.body.effective_date
      ? String(req.body.effective_date).trim()
      : null;
    const statusNotes = req.body.status_notes
      ? String(req.body.status_notes).trim()
      : null;
    const statusUpdatedBy = req.user?.userId ?? req.user?.id ?? null;

    await pool.query(
      `UPDATE residents
       SET status = ?, status_updated_at = CURRENT_TIMESTAMP, status_updated_by = ?,
           status_reason = ?, effective_date = ?, status_notes = ?
       WHERE id = ?`,
      [
        status,
        statusUpdatedBy,
        statusReason,
        effectiveDate,
        statusNotes,
        residentId,
      ]
    );

    await recordStatusHistory(pool, {
      societyId,
      entityType: "resident",
      entityId: residentId,
      oldStatus: existingRows[0]?.status || null,
      newStatus: status,
      reason: statusReason,
      effectiveDate,
      changedBy: statusUpdatedBy,
    });

    const [updated] = await pool.query(
      "SELECT * FROM residents WHERE id = ? LIMIT 1",
      [residentId]
    );

    return res.json({
      success: true,
      message: "Resident status updated successfully",
      data: updated[0],
    });
  } catch (error) {
    console.error("Update resident status error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const assignPropertyOwner = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    const {
      property_id,
      resident_id,
      ownership_type = "primary",
      ownership_percentage = 100,
      start_date,
    } = req.body;

    const propId = parsePositiveInt(property_id);
    const resId = parsePositiveInt(resident_id);
    if (!societyId || !propId || !resId || !start_date) {
      return res.status(400).json({
        success: false,
        message: "property_id, resident_id, and start_date are required",
      });
    }

    const pct = Number(ownership_percentage);
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
      return res.status(400).json({
        success: false,
        message: "Ownership percentage must be between 0 and 100",
      });
    }

    const [activeOwners] = await pool.query(
      `SELECT id, resident_id, ownership_type, ownership_percentage
       FROM property_owners
       WHERE society_id = ? AND property_id = ? AND status = 'active'`,
      [societyId, propId]
    );

    if (activeOwners.some((o) => o.resident_id === resId)) {
      return res.status(409).json({
        success: false,
        message: "This resident is already an active owner of this property",
      });
    }

    if (
      ownership_type === "primary" &&
      activeOwners.some((o) => o.ownership_type === "primary")
    ) {
      return res.status(409).json({
        success: false,
        message: "This property already has an active primary owner",
      });
    }

    const currentTotalPct = activeOwners.reduce(
      (sum, o) => sum + Number(o.ownership_percentage || 0),
      0
    );
    if (currentTotalPct + pct > 100) {
      return res.status(400).json({
        success: false,
        message: `Total active ownership percentage cannot exceed 100% (current: ${currentTotalPct}%)`,
      });
    }

    const [result] = await pool.query(
      `INSERT INTO property_owners
       (society_id, property_id, resident_id, ownership_type, ownership_percentage, start_date, status)
       VALUES (?, ?, ?, ?, ?, ?, 'active')`,
      [societyId, propId, resId, ownership_type, pct, start_date]
    );

    const [created] = await pool.query(
      "SELECT * FROM property_owners WHERE id = ? LIMIT 1",
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: "Property owner assigned successfully",
      data: created[0],
    });
  } catch (error) {
    console.error("Assign property owner error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const assignPropertyTenant = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    const {
      property_id,
      floor_id = null,
      occupancy_scope = null,
      resident_id,
      start_date,
      agreement_file = null,
      security_deposit = null,
      monthly_rent = null,
    } = req.body;

    const propId = parsePositiveInt(property_id);
    const resId = parsePositiveInt(resident_id);
    const requestedScope = occupancy_scope ? String(occupancy_scope).trim() : null;
    const parsedFloorId = requestedScope === "whole_property" ? null : parsePositiveInt(floor_id);

    if (!societyId || !propId || !resId || !start_date) {
      return res.status(400).json({
        success: false,
        message:
          "society_id, property_id, resident_id, and start_date are required",
      });
    }

    if (requestedScope === "floor" && !parsedFloorId) {
      return res.status(400).json({
        success: false,
        message: "Please select a floor for floor-level tenancy",
      });
    }

    await conn.beginTransaction();

    if (parsedFloorId) {
      const [floorRows] = await conn.query(
        "SELECT id, status, floor_name FROM property_floors WHERE id = ? AND society_id = ? AND property_id = ? LIMIT 1",
        [parsedFloorId, societyId, propId]
      );
      if (floorRows.length === 0) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: "Selected floor does not belong to the selected property",
        });
      }
      if (floorRows[0].status !== "active") {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: "Only active floors are available for new tenancy assignments",
        });
      }
    }

    const [activeTenants] = await conn.query(
      `SELECT id, floor_id
       FROM property_tenants
       WHERE society_id = ? AND property_id = ? AND status = 'active'
       FOR UPDATE`,
      [societyId, propId]
    );

    if (parsedFloorId === null) {
      // Whole property tenancy: reject if whole property OR any floor is occupied
      if (activeTenants.length > 0) {
        await conn.rollback();
        const hasFloorOccupancy = activeTenants.some((t) => t.floor_id !== null);
        return res.status(409).json({
          success: false,
          message: hasFloorOccupancy
            ? "Cannot assign whole-property tenancy because one or more floors are already occupied"
            : "This property already has an active tenancy",
        });
      }
    } else {
      // Floor-level tenancy: reject if whole property OR the same floor is occupied
      if (activeTenants.some((t) => t.floor_id === null)) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          message: "Whole property is already occupied by an active tenant",
        });
      }
      if (activeTenants.some((t) => Number(t.floor_id) === parsedFloorId)) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          message: "This floor is already occupied by an active tenant",
        });
      }
    }

    const [result] = await conn.query(
      `INSERT INTO property_tenants
       (society_id, property_id, floor_id, resident_id, start_date, agreement_file, security_deposit, monthly_rent, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
      [
        societyId,
        propId,
        parsedFloorId,
        resId,
        start_date,
        agreement_file,
        security_deposit,
        monthly_rent,
      ]
    );

    await conn.commit();

    const [created] = await pool.query(
      "SELECT * FROM property_tenants WHERE id = ? LIMIT 1",
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: "Property tenant assigned successfully",
      data: created[0],
    });
  } catch (error) {
    await conn.rollback();
    console.error("Assign property tenant error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  } finally {
    conn.release();
  }
};

export const addPropertyFamilyMember = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    const {
      property_id,
      resident_id,
      related_to_resident_id,
      relationship = "other",
    } = req.body;

    const propId = parsePositiveInt(property_id);
    const resId = parsePositiveInt(resident_id);
    const relatedId = parsePositiveInt(related_to_resident_id);
    if (!societyId || !propId || !resId || !relatedId) {
      return res.status(400).json({
        success: false,
        message:
          "society_id, property_id, resident_id, and related_to_resident_id are required",
      });
    }

    const [result] = await pool.query(
      `INSERT INTO property_family_members
       (society_id, property_id, resident_id, related_to_resident_id, relationship)
       VALUES (?, ?, ?, ?, ?)`,
      [societyId, propId, resId, relatedId, relationship]
    );

    const [created] = await pool.query(
      "SELECT * FROM property_family_members WHERE id = ? LIMIT 1",
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: "Family member added successfully",
      data: created[0],
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "This family member association already exists",
      });
    }
    console.error("Add family member error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};


export const transferPropertyOwnership = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    const {
      property_id,
      new_primary_owner_id,
      co_owners = [],
      transfer_date,
    } = req.body;

    const propId = parsePositiveInt(property_id);
    const primaryOwnerId = parsePositiveInt(new_primary_owner_id);
    if (!societyId || !propId || !primaryOwnerId || !transfer_date) {
      return res.status(400).json({
        success: false,
        message:
          "society_id, property_id, new_primary_owner_id, and transfer_date are required",
      });
    }

    await conn.beginTransaction();

    const [residentRows] = await conn.query(
      "SELECT id FROM residents WHERE id = ? AND society_id = ? AND deleted_at IS NULL LIMIT 1",
      [primaryOwnerId, societyId]
    );
    if (residentRows.length === 0) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: "Selected new owner does not belong to this society",
      });
    }

    await conn.query(
      `UPDATE property_owners
       SET status = 'inactive', end_date = ?
       WHERE society_id = ? AND property_id = ? AND status = 'active'`,
      [transfer_date, societyId, propId]
    );

    const coOwnersList = Array.isArray(co_owners) ? co_owners : [];
    const totalCoPct = coOwnersList.reduce(
      (sum, c) => sum + Number(c?.ownership_percentage || 0),
      0
    );
    const primaryPct = Math.max(0, 100 - totalCoPct);
    if (primaryPct <= 0 || totalCoPct > 100) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: "Total ownership share cannot exceed 100%",
      });
    }

    await conn.query(
      `INSERT INTO property_owners
       (society_id, property_id, resident_id, ownership_type, ownership_percentage, start_date, status)
       VALUES (?, ?, ?, 'primary', ?, ?, 'active')`,
      [societyId, propId, primaryOwnerId, primaryPct, transfer_date]
    );

    for (const co of coOwnersList) {
      const coId = parsePositiveInt(co?.resident_id);
      const coPct = Number(co?.ownership_percentage || 0);
      if (coId && coPct > 0) {
        await conn.query(
          `INSERT INTO property_owners
           (society_id, property_id, resident_id, ownership_type, ownership_percentage, start_date, status)
           VALUES (?, ?, ?, 'co_owner', ?, ?, 'active')`,
          [societyId, propId, coId, coPct, transfer_date]
        );
      }
    }

    await conn.commit();
    return res.json({
      success: true,
      message: "Property ownership transferred successfully",
    });
  } catch (error) {
    await conn.rollback();
    console.error("Transfer property ownership error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  } finally {
    conn.release();
  }
};

export const renewOrTerminateTenant = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const tenantId = parsePositiveInt(req.params.id);
    const {
      action,
      new_start_date = null,
      new_end_date = null,
      monthly_rent = null,
      security_deposit = null,
      agreement_file = null,
      move_out_date = null,
    } = req.body;

    if (!tenantId || !["renew", "terminate", "complete"].includes(action)) {
      return res.status(400).json({
        success: false,
        message: "Valid tenant ID and action (renew, terminate, complete) are required",
      });
    }

    const [rows] = await conn.query(
      "SELECT * FROM property_tenants WHERE id = ? LIMIT 1",
      [tenantId]
    );
    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Tenancy record not found",
      });
    }

    const current = rows[0];
    await conn.beginTransaction();

    await conn.query(
      "UPDATE property_tenants SET status = 'inactive', end_date = COALESCE(?, end_date, CURDATE()) WHERE id = ?",
      [move_out_date || new_start_date || null, tenantId]
    );

    if (action === "renew") {
      await conn.query(
        `INSERT INTO property_tenants
         (society_id, property_id, floor_id, resident_id, start_date, end_date, agreement_file, security_deposit, monthly_rent, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
        [
          current.society_id,
          current.property_id,
          current.floor_id ?? null,
          current.resident_id,
          new_start_date || new Date().toISOString().split("T")[0],
          new_end_date || null,
          agreement_file || current.agreement_file,
          security_deposit ?? current.security_deposit,
          monthly_rent ?? current.monthly_rent,
        ]
      );
    }

    await conn.commit();
    return res.json({
      success: true,
      message: `Tenancy ${action}d successfully`,
    });
  } catch (error) {
    await conn.rollback();
    console.error("Tenant action error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  } finally {
    conn.release();
  }
};


export const deleteResident = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const residentId = parsePositiveInt(req.params.id);
    if (!residentId) {
      return res.status(400).json({
        success: false,
        message: "Invalid resident ID",
      });
    }

    const { societyId, isSuperAdmin } = ctx;
    const [existingRows] =
      isSuperAdmin && !societyId
        ? await pool.query("SELECT id FROM residents WHERE id = ? LIMIT 1", [
          residentId,
        ])
        : await pool.query(
          "SELECT id FROM residents WHERE id = ? AND society_id = ? LIMIT 1",
          [residentId, societyId]
        );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Resident not found",
      });
    }

    const permanent = req.query.permanent === "true" || req.body?.permanent === true;
    if (permanent) {
      const [permRows] = await pool.query(
        `SELECT 1 FROM role_permissions rp
         JOIN permissions p ON rp.permissionId = p.id
         JOIN users u ON u.role_id = rp.roleId
         WHERE u.id = ? AND p.permissionName = 'resident.permanent_delete' LIMIT 1`,
        [req.user?.userId ?? req.user?.id]
      );
      if (permRows.length === 0) {
        return res.status(403).json({
          success: false,
          message: "Forbidden: missing resident.permanent_delete permission",
        });
      }
    }
    const deletedBy = req.user?.userId ?? req.user?.id ?? null;

    if (permanent) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        await conn.query("DELETE FROM property_family_members WHERE resident_id = ? OR related_to_resident_id = ?", [residentId, residentId]);
        await conn.query("DELETE FROM property_owners WHERE resident_id = ?", [residentId]);
        await conn.query("DELETE FROM property_tenants WHERE resident_id = ?", [residentId]);
        await conn.query("DELETE FROM residents WHERE id = ?", [residentId]);
        await conn.commit();
      } catch (txErr) {
        await conn.rollback();
        throw txErr;
      } finally {
        conn.release();
      }
    } else {
      await pool.query(
        "UPDATE residents SET status = 'inactive', is_deleted = TRUE, deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ?",
        [deletedBy, residentId]
      );
    }

    await logAudit(pool, {
      societyId,
      entityType: "resident",
      entityId: residentId,
      action: permanent ? "permanent_delete" : "soft_delete",
      changedBy: deletedBy,
    });

    return res.json({
      success: true,
      message: permanent
        ? "Resident deleted permanently"
        : "Resident deactivated and marked as deleted",
    });
  } catch (error) {
    console.error("Delete resident error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};


export const searchResidents = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    const q = String(req.query.q || "").trim();
    const conditions = [];
    const params = [];

    if (societyId) {
      conditions.push("society_id = ?");
      params.push(societyId);
    }
    if (q) {
      conditions.push("(TRIM(CONCAT_WS(' ', first_name, NULLIF(last_name, ''))) LIKE ? OR mobile LIKE ?)");
      params.push(`%${q}%`, `%${q}%`);
    }

    if (req.query.first_name && String(req.query.first_name).trim()) {
      conditions.push("t.first_name LIKE ?");
      params.push(`%${String(req.query.first_name).trim()}%`);
    }
    if (req.query.last_name && String(req.query.last_name).trim()) {
      conditions.push("t.last_name LIKE ?");
      params.push(`%${String(req.query.last_name).trim()}%`);
    }
    if (req.query.name && String(req.query.name).trim()) {
      conditions.push("t.name LIKE ?");
      params.push(`%${String(req.query.name).trim()}%`);
    }
    if (req.query.email && String(req.query.email).trim()) {
      conditions.push("t.email LIKE ?");
      params.push(`%${String(req.query.email).trim()}%`);
    }
    if (req.query.mobile && String(req.query.mobile).trim()) {
      conditions.push("t.mobile LIKE ?");
      params.push(`%${String(req.query.mobile).trim()}%`);
    }
    if (req.query.created_at && String(req.query.created_at).trim()) {
      conditions.push("DATE(t.created_at) = ?");
      params.push(String(req.query.created_at).trim());
    }
    if (req.query.deleted_at && String(req.query.deleted_at).trim()) {
      conditions.push("DATE(t.deleted_at) = ?");
      params.push(String(req.query.deleted_at).trim());
    }
    if (req.query.wp_number && String(req.query.wp_number).trim()) {
      conditions.push("t.wp_number LIKE ?");
      params.push(`%${String(req.query.wp_number).trim()}%`);
    }
    if (req.query.status_reason && String(req.query.status_reason).trim()) {
      conditions.push("t.status_reason LIKE ?");
      params.push(`%${String(req.query.status_reason).trim()}%`);
    }
    if (req.query.notes && String(req.query.notes).trim()) {
      conditions.push("t.notes LIKE ?");
      params.push(`%${String(req.query.notes).trim()}%`);
    }
    if (req.query.deleted_by && String(req.query.deleted_by).trim()) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users du WHERE du.id = t.deleted_by AND du.name LIKE ?)"
      );
      params.push(`%${String(req.query.deleted_by).trim()}%`);
    }
    if (req.query.updated_at && String(req.query.updated_at).trim()) {
      conditions.push("DATE(t.updated_at) = ?");
      params.push(String(req.query.updated_at).trim());
    }
    if (req.query.status_updated_at && String(req.query.status_updated_at).trim()) {
      conditions.push("DATE(t.status_updated_at) = ?");
      params.push(String(req.query.status_updated_at).trim());
    }
    if (req.query.created_by && String(req.query.created_by).trim()) {
      conditions.push("t.created_by_name LIKE ?");
      params.push(`%${String(req.query.created_by).trim()}%`);
    }
    if (req.query.updated_by && String(req.query.updated_by).trim()) {
      conditions.push("t.updated_by_name LIKE ?");
      params.push(`%${String(req.query.updated_by).trim()}%`);
    }
    if (req.query.move_in_date && String(req.query.move_in_date).trim()) {
      conditions.push("DATE(t.move_in_date) = ?");
      params.push(String(req.query.move_in_date).trim());
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const [rows] = await pool.query(
      `SELECT id, society_id, TRIM(CONCAT_WS(' ', first_name, NULLIF(last_name, ''))) AS name, mobile, email, status
       FROM residents
       ${whereClause}
       ORDER BY name ASC
       LIMIT 50`,
      params
    );

    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Search residents error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const getResidentRelationships = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const residentId = parsePositiveInt(req.params.id);
    if (!residentId) {
      return res.status(400).json({
        success: false,
        message: "Invalid resident ID",
      });
    }

    const [owners] = await pool.query(
      `SELECT po.*, p.property_number, p.property_type, s.name AS society_name
       FROM property_owners po
       INNER JOIN properties p ON po.property_id = p.id
       INNER JOIN societies s ON po.society_id = s.id
       WHERE po.resident_id = ?
       ORDER BY po.start_date DESC, po.id DESC`,
      [residentId]
    );

    const [tenants] = await pool.query(
      `SELECT pt.*, p.property_number, p.property_type, s.name AS society_name
       FROM property_tenants pt
       INNER JOIN properties p ON pt.property_id = p.id
       INNER JOIN societies s ON pt.society_id = s.id
       WHERE pt.resident_id = ?
       ORDER BY pt.start_date DESC, pt.id DESC`,
      [residentId]
    );

    const [familyMembers] = await pool.query(
      `SELECT pfm.*, p.property_number, p.property_type, s.name AS society_name,
              rr.name AS related_to_name, rr.mobile AS related_to_mobile
       FROM property_family_members pfm
       INNER JOIN properties p ON pfm.property_id = p.id
       INNER JOIN societies s ON pfm.society_id = s.id
       LEFT JOIN residents rr ON pfm.related_to_resident_id = rr.id
       WHERE pfm.resident_id = ? OR pfm.related_to_resident_id = ?
       ORDER BY pfm.id DESC`,
      [residentId, residentId]
    );

    return res.json({
      success: true,
      data: { owners, tenants, familyMembers },
    });
  } catch (error) {
    console.error("Get resident relationships error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const getResidentActivity = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const residentId = parsePositiveInt(req.params.id);
    if (!residentId) {
      return res.status(400).json({
        success: false,
        message: "Invalid resident ID",
      });
    }

    const [rows] = await pool.query(
      `SELECT ral.*, u.name AS performed_by_name
       FROM audit_logs ral
       LEFT JOIN users u ON ral.performed_by = u.id
       WHERE ral.resident_id = ?
       ORDER BY ral.created_at DESC, ral.id DESC
       LIMIT 100`,
      [residentId]
    );

    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Get resident activity error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

const logResidentActivity = async ({
  societyId,
  residentId,
  action,
  entityType,
  entityId,
  description = null,
  oldValues = null,
  newValues = null,
  performedBy = null,
}) => {
  try {
    await pool.query(
      `INSERT INTO audit_logs
        (society_id, resident_id, action, entity_type, entity_id, description, old_values, new_values, performed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        societyId,
        residentId,
        action,
        entityType,
        entityId,
        description,
        oldValues ? JSON.stringify(oldValues) : null,
        newValues ? JSON.stringify(newValues) : null,
        performedBy,
      ]
    );
  } catch (err) {
    console.error("Failed to log resident activity:", err.message);
  }
};

export const getResidentProperties = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) return res.status(ctx.error.status).json({ success: false, message: ctx.error.message });
    const residentId = parsePositiveInt(req.params.id);
    if (!residentId) return res.status(400).json({ success: false, message: "Invalid resident ID" });

    const [rows] = await pool.query(
      `SELECT 'owner' AS role_category, po.id AS relationship_id, po.society_id, s.name AS society_name,
              p.id AS property_id, p.property_number, p.property_type,
              CASE WHEN po.ownership_type = 'primary' THEN 'Primary Owner' ELSE 'Co-owner' END AS relationship,
              po.status AS relationship_status, po.start_date, po.end_date
       FROM property_owners po
       JOIN properties p ON po.property_id = p.id
       JOIN societies s ON po.society_id = s.id
       WHERE po.resident_id = ?
       UNION ALL
       SELECT 'tenant' AS role_category, pt.id AS relationship_id, pt.society_id, s.name AS society_name,
              p.id AS property_id, p.property_number, p.property_type,
              'Tenant' AS relationship, pt.status AS relationship_status, pt.start_date, pt.end_date
       FROM property_tenants pt
       JOIN properties p ON pt.property_id = p.id
       JOIN societies s ON pt.society_id = s.id
       WHERE pt.resident_id = ?
       UNION ALL
       SELECT 'family_member' AS role_category, pfm.id AS relationship_id, pfm.society_id, s.name AS society_name,
              p.id AS property_id, p.property_number, p.property_type,
              CONCAT('Family Member (', pfm.relationship, ')') AS relationship,
              pfm.status AS relationship_status, pfm.start_date, pfm.end_date
       FROM property_family_members pfm
       JOIN properties p ON pfm.property_id = p.id
       JOIN societies s ON pfm.society_id = s.id
       WHERE pfm.resident_id = ?
       ORDER BY start_date DESC`,
      [residentId, residentId, residentId]
    );
    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Get resident properties error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const getResidentOwnerships = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) return res.status(ctx.error.status).json({ success: false, message: ctx.error.message });
    const residentId = parsePositiveInt(req.params.id);
    if (!residentId) return res.status(400).json({ success: false, message: "Invalid resident ID" });

    const [rows] = await pool.query(
      `SELECT po.*, s.name AS society_name, p.property_number, p.property_type
       FROM property_owners po
       JOIN properties p ON po.property_id = p.id
       JOIN societies s ON po.society_id = s.id
       WHERE po.resident_id = ?
       ORDER BY po.status = 'active' DESC, po.start_date DESC`,
      [residentId]
    );
    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Get resident ownerships error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const updatePropertyOwnership = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) return res.status(ctx.error.status).json({ success: false, message: ctx.error.message });
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: "Invalid ownership ID" });

    const { ownership_type, ownership_percentage, start_date, notes } = req.body || {};
    const [existing] = await pool.query("SELECT * FROM property_owners WHERE id = ? LIMIT 1", [id]);
    if (existing.length === 0) return res.status(404).json({ success: false, message: "Ownership record not found" });
    if (ctx.societyId && existing[0].society_id !== ctx.societyId) {
      return res.status(403).json({ success: false, message: "Forbidden: cross-society access denied" });
    }

    await pool.query(
      `UPDATE property_owners SET
        ownership_type = COALESCE(?, ownership_type),
        ownership_percentage = ?,
        start_date = COALESCE(?, start_date),
        notes = COALESCE(?, notes)
       WHERE id = ?`,
      [ownership_type || null, ownership_percentage ?? existing[0].ownership_percentage, start_date || null, notes ?? null, id]
    );

    return res.json({ success: true, message: "Ownership updated successfully" });
  } catch (error) {
    console.error("Update property ownership error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const endPropertyOwnership = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) return res.status(ctx.error.status).json({ success: false, message: ctx.error.message });
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: "Invalid ownership ID" });

    const { end_date, notes } = req.body;
    const [existing] = await pool.query("SELECT * FROM property_owners WHERE id = ? LIMIT 1", [id]);
    if (existing.length === 0) return res.status(404).json({ success: false, message: "Ownership record not found" });
    if (ctx.societyId && existing[0].society_id !== ctx.societyId) {
      return res.status(403).json({ success: false, message: "Forbidden: cross-society access denied" });
    }

    await pool.query(
      `UPDATE property_owners SET status = 'ended', end_date = COALESCE(?, CURDATE()), notes = COALESCE(?, notes) WHERE id = ?`,
      [end_date || null, notes ?? null, id]
    );
    await logResidentActivity({
      societyId: existing[0].society_id,
      residentId: existing[0].resident_id,
      action: "ownership_ended",
      entityType: "property_owner",
      entityId: id,
      description: `Ownership ended for property #${existing[0].property_id}`,
      oldValues: { status: existing[0].status },
      newValues: { status: "ended", end_date: end_date || null },
      performedBy: req.user?.userId ?? req.user?.id ?? null,
    });
    return res.json({ success: true, message: "Ownership ended successfully" });
  } catch (error) {
    console.error("End property ownership error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const getResidentTenancies = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) return res.status(ctx.error.status).json({ success: false, message: ctx.error.message });
    const residentId = parsePositiveInt(req.params.id);
    if (!residentId) return res.status(400).json({ success: false, message: "Invalid resident ID" });

    const [rows] = await pool.query(
      `SELECT pt.*, s.name AS society_name, p.property_number, p.property_type
       FROM property_tenants pt
       JOIN properties p ON pt.property_id = p.id
       JOIN societies s ON pt.society_id = s.id
       WHERE pt.resident_id = ?
       ORDER BY pt.status = 'active' DESC, pt.start_date DESC`,
      [residentId]
    );
    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Get resident tenancies error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const updatePropertyTenant = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) return res.status(ctx.error.status).json({ success: false, message: ctx.error.message });
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: "Invalid tenancy ID" });

    const { tenant_type, start_date, end_date, monthly_rent, security_deposit, agreement_file, notes } = req.body;
    const [existing] = await pool.query("SELECT * FROM property_tenants WHERE id = ? LIMIT 1", [id]);
    if (existing.length === 0) return res.status(404).json({ success: false, message: "Tenancy record not found" });
    if (ctx.societyId && existing[0].society_id !== ctx.societyId) {
      return res.status(403).json({ success: false, message: "Forbidden: cross-society access denied" });
    }

    await pool.query(
      `UPDATE property_tenants SET
        tenant_type = COALESCE(?, tenant_type),
        start_date = COALESCE(?, start_date),
        end_date = ?,
        monthly_rent = ?,
        security_deposit = ?,
        agreement_file = COALESCE(?, agreement_file),
        notes = COALESCE(?, notes)
       WHERE id = ?`,
      [
        tenant_type || null,
        start_date || null,
        end_date ?? existing[0].end_date,
        monthly_rent ?? existing[0].monthly_rent,
        security_deposit ?? existing[0].security_deposit,
        agreement_file || null,
        notes ?? null,
        id,
      ]
    );
    return res.json({ success: true, message: "Tenancy updated successfully" });
  } catch (error) {
    console.error("Update property tenant error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const changeTenancyStatus = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) return res.status(ctx.error.status).json({ success: false, message: ctx.error.message });
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: "Invalid tenancy ID" });

    const { status, end_date, notes } = req.body;
    if (!["active", "completed", "terminated", "inactive"].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid tenancy status" });
    }
    const [existing] = await pool.query("SELECT * FROM property_tenants WHERE id = ? LIMIT 1", [id]);
    if (existing.length === 0) return res.status(404).json({ success: false, message: "Tenancy record not found" });
    if (ctx.societyId && existing[0].society_id !== ctx.societyId) {
      return res.status(403).json({ success: false, message: "Forbidden: cross-society access denied" });
    }

    await pool.query(
      `UPDATE property_tenants SET status = ?, end_date = COALESCE(?, end_date), notes = COALESCE(?, notes) WHERE id = ?`,
      [status, end_date || null, notes ?? null, id]
    );
    await logResidentActivity({
      societyId: existing[0].society_id,
      residentId: existing[0].resident_id,
      action: `tenancy_${status}`,
      entityType: "property_tenant",
      entityId: id,
      description: `Tenancy status changed to ${status} for property #${existing[0].property_id}`,
      oldValues: { status: existing[0].status },
      newValues: { status, end_date: end_date || null },
      performedBy: req.user?.userId ?? req.user?.id ?? null,
    });
    return res.json({ success: true, message: "Tenancy status updated successfully" });
  } catch (error) {
    console.error("Change tenancy status error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const getResidentFamilyMembers = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) return res.status(ctx.error.status).json({ success: false, message: ctx.error.message });
    const residentId = parsePositiveInt(req.params.id);
    if (!residentId) return res.status(400).json({ success: false, message: "Invalid resident ID" });

    const [rows] = await pool.query(
      `SELECT pfm.*, s.name AS society_name, p.property_number,
              r.name AS family_member_name, r.mobile AS family_member_mobile,
              rel.name AS related_to_name
       FROM property_family_members pfm
       JOIN properties p ON pfm.property_id = p.id
       JOIN societies s ON pfm.society_id = s.id
       JOIN residents r ON pfm.resident_id = r.id
       LEFT JOIN residents rel ON pfm.related_to_resident_id = rel.id
       WHERE pfm.resident_id = ? OR pfm.related_to_resident_id = ?
       ORDER BY pfm.status = 'active' DESC, pfm.created_at DESC`,
      [residentId, residentId]
    );
    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Get resident family members error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const updatePropertyFamilyMember = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) return res.status(ctx.error.status).json({ success: false, message: ctx.error.message });
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: "Invalid family member ID" });

    const { relationship, custom_relationship, related_to_resident_id, start_date, end_date, notes } = req.body;
    const [existing] = await pool.query("SELECT * FROM property_family_members WHERE id = ? LIMIT 1", [id]);
    if (existing.length === 0) return res.status(404).json({ success: false, message: "Family member record not found" });
    if (ctx.societyId && existing[0].society_id !== ctx.societyId) {
      return res.status(403).json({ success: false, message: "Forbidden: cross-society access denied" });
    }

    await pool.query(
      `UPDATE property_family_members SET
        relationship = COALESCE(?, relationship),
        custom_relationship = ?,
        related_to_resident_id = COALESCE(?, related_to_resident_id),
        start_date = ?,
        end_date = ?,
        notes = COALESCE(?, notes)
       WHERE id = ?`,
      [
        relationship || null,
        custom_relationship ?? existing[0].custom_relationship,
        related_to_resident_id || null,
        start_date ?? existing[0].start_date,
        end_date ?? existing[0].end_date,
        notes ?? null,
        id,
      ]
    );
    return res.json({ success: true, message: "Family member updated successfully" });
  } catch (error) {
    console.error("Update property family member error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const changeFamilyMemberStatus = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) return res.status(ctx.error.status).json({ success: false, message: ctx.error.message });
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: "Invalid family member ID" });

    const { status, end_date, notes } = req.body;
    if (!["active", "inactive"].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid status" });
    }
    const [existing] = await pool.query("SELECT * FROM property_family_members WHERE id = ? LIMIT 1", [id]);
    if (existing.length === 0) return res.status(404).json({ success: false, message: "Family member record not found" });
    if (ctx.societyId && existing[0].society_id !== ctx.societyId) {
      return res.status(403).json({ success: false, message: "Forbidden: cross-society access denied" });
    }

    await pool.query(
      `UPDATE property_family_members SET status = ?, end_date = COALESCE(?, end_date), notes = COALESCE(?, notes) WHERE id = ?`,
      [status, end_date || null, notes ?? null, id]
    );
    await logResidentActivity({
      societyId: existing[0].society_id,
      residentId: existing[0].resident_id,
      action: `family_member_${status}`,
      entityType: "property_family_member",
      entityId: id,
      description: `Family relationship status changed to ${status}`,
      oldValues: { status: existing[0].status },
      newValues: { status, end_date: end_date || null },
      performedBy: req.user?.userId ?? req.user?.id ?? null,
    });
    return res.json({ success: true, message: "Family member status updated successfully" });
  } catch (error) {
    console.error("Change family member status error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};


const formatDateDDMMYYYY = (val) => {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
};

const formatReadableLabel = (val) => {
  if (!val) return "";
  return String(val)
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
};

const RESIDENT_TYPE_LABELS = {
  primary_owner: "Primary Owner",
  co_owner: "Co-owner",
  tenant: "Tenant",
  family_member: "Family Member",
};

export const exportResidents = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    const deletedCondition = "r.deleted_at IS NULL";

    const baseUnion = `
      SELECT
        r.id,
        r.society_id,
        s.name AS society_name,
        s.theme_color AS society_color,
        r.first_name,
        r.last_name,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS name,
        r.mobile,
        r.wp_number,
        r.email,
        r.move_in_date,
        r.notes,
        r.status_reason,
        r.status,
        r.status_updated_at,
        r.created_by,
        (SELECT cu.name FROM users cu WHERE cu.id = r.created_by LIMIT 1) AS created_by_name,
        r.updated_by,
        (SELECT uu.name FROM users uu WHERE uu.id = r.updated_by LIMIT 1) AS updated_by_name,
        r.created_at,
        r.updated_at,
        r.deleted_at,
        r.deleted_by,
        (SELECT du.name FROM users du WHERE du.id = r.deleted_by LIMIT 1) AS deleted_by_name,
        p.id AS property_id,
        p.property_number,
        p.property_type,
        p.structure_id,
        ss.name AS structure_name,
        p.property_status,
        IF(po.ownership_type = 'primary', 'primary_owner', 'co_owner') AS resident_type,
        po.ownership_type,
        po.ownership_percentage,
        NULL AS relationship,
        NULL AS related_to_name,
        po.start_date AS rel_start_date,
        po.end_date AS rel_end_date,
        NULL AS tenancy_status,
        po.status AS relation_status
      FROM property_owners po
      INNER JOIN residents r ON po.resident_id = r.id AND ${deletedCondition}
      INNER JOIN societies s ON r.society_id = s.id
      INNER JOIN properties p ON po.property_id = p.id
      LEFT JOIN society_structures ss ON p.structure_id = ss.id

      UNION ALL

      SELECT
        r.id,
        r.society_id,
        s.name AS society_name,
        s.theme_color AS society_color,
        r.first_name,
        r.last_name,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS name,
        r.mobile,
        r.wp_number,
        r.email,
        r.move_in_date,
        r.notes,
        r.status_reason,
        r.status,
        r.status_updated_at,
        r.created_by,
        (SELECT cu.name FROM users cu WHERE cu.id = r.created_by LIMIT 1) AS created_by_name,
        r.updated_by,
        (SELECT uu.name FROM users uu WHERE uu.id = r.updated_by LIMIT 1) AS updated_by_name,
        r.created_at,
        r.updated_at,
        r.deleted_at,
        r.deleted_by,
        (SELECT du.name FROM users du WHERE du.id = r.deleted_by LIMIT 1) AS deleted_by_name,
        p.id AS property_id,
        p.property_number,
        p.property_type,
        p.structure_id,
        ss.name AS structure_name,
        p.property_status,
        'tenant' AS resident_type,
        NULL AS ownership_type,
        NULL AS ownership_percentage,
        NULL AS relationship,
        NULL AS related_to_name,
        pt.start_date AS rel_start_date,
        pt.end_date AS rel_end_date,
        pt.status AS tenancy_status,
        pt.status AS relation_status
      FROM property_tenants pt
      INNER JOIN residents r ON pt.resident_id = r.id AND ${deletedCondition}
      INNER JOIN societies s ON r.society_id = s.id
      INNER JOIN properties p ON pt.property_id = p.id
      LEFT JOIN society_structures ss ON p.structure_id = ss.id

      UNION ALL

      SELECT
        r.id,
        r.society_id,
        s.name AS society_name,
        s.theme_color AS society_color,
        r.first_name,
        r.last_name,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS name,
        r.mobile,
        r.wp_number,
        r.email,
        r.move_in_date,
        r.notes,
        r.status_reason,
        r.status,
        r.status_updated_at,
        r.created_by,
        (SELECT cu.name FROM users cu WHERE cu.id = r.created_by LIMIT 1) AS created_by_name,
        r.updated_by,
        (SELECT uu.name FROM users uu WHERE uu.id = r.updated_by LIMIT 1) AS updated_by_name,
        r.created_at,
        r.updated_at,
        r.deleted_at,
        r.deleted_by,
        (SELECT du.name FROM users du WHERE du.id = r.deleted_by LIMIT 1) AS deleted_by_name,
        p.id AS property_id,
        p.property_number,
        p.property_type,
        p.structure_id,
        ss.name AS structure_name,
        p.property_status,
        'family_member' AS resident_type,
        NULL AS ownership_type,
        NULL AS ownership_percentage,
        pfm.relationship,
        TRIM(CONCAT_WS(' ', rel_r.first_name, NULLIF(rel_r.last_name, ''))) AS related_to_name,
        NULL AS rel_start_date,
        NULL AS rel_end_date,
        NULL AS tenancy_status,
        'active' AS relation_status
      FROM property_family_members pfm
      INNER JOIN residents r ON pfm.resident_id = r.id AND ${deletedCondition}
      INNER JOIN societies s ON r.society_id = s.id
      INNER JOIN properties p ON pfm.property_id = p.id
      LEFT JOIN society_structures ss ON p.structure_id = ss.id
      LEFT JOIN residents rel_r ON pfm.related_to_resident_id = rel_r.id

      UNION ALL

      SELECT
        r.id,
        r.society_id,
        s.name AS society_name,
        s.theme_color AS society_color,
        r.first_name,
        r.last_name,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS name,
        r.mobile,
        r.wp_number,
        r.email,
        r.move_in_date,
        r.notes,
        r.status_reason,
        r.status,
        r.status_updated_at,
        r.created_by,
        (SELECT cu.name FROM users cu WHERE cu.id = r.created_by LIMIT 1) AS created_by_name,
        r.updated_by,
        (SELECT uu.name FROM users uu WHERE uu.id = r.updated_by LIMIT 1) AS updated_by_name,
        r.created_at,
        r.updated_at,
        r.deleted_at,
        r.deleted_by,
        (SELECT du.name FROM users du WHERE du.id = r.deleted_by LIMIT 1) AS deleted_by_name,
        NULL AS property_id,
        NULL AS property_number,
        NULL AS property_type,
        NULL AS structure_id,
        NULL AS structure_name,
        NULL AS property_status,
        NULL AS resident_type,
        NULL AS ownership_type,
        NULL AS ownership_percentage,
        NULL AS relationship,
        NULL AS related_to_name,
        NULL AS rel_start_date,
        NULL AS rel_end_date,
        NULL AS tenancy_status,
        NULL AS relation_status
      FROM residents r
      INNER JOIN societies s ON r.society_id = s.id
      WHERE ${deletedCondition}
        AND NOT EXISTS (SELECT 1 FROM property_owners po WHERE po.resident_id = r.id)
        AND NOT EXISTS (SELECT 1 FROM property_tenants pt WHERE pt.resident_id = r.id)
        AND NOT EXISTS (SELECT 1 FROM property_family_members pfm WHERE pfm.resident_id = r.id)
    `;

    const conditions = [];
    const params = [];

    if (societyId) {
      conditions.push("t.society_id = ?");
      params.push(societyId);
    }

    if (req.query.society_name && String(req.query.society_name).trim()) {
      conditions.push("t.society_name LIKE ?");
      params.push(`%${String(req.query.society_name).trim()}%`);
    }

    if (req.query.society_code && String(req.query.society_code).trim()) {
      conditions.push("t.society_code LIKE ?");
      params.push(`%${String(req.query.society_code).trim()}%`);
    }

    if (req.query.status && String(req.query.status).trim()) {
      conditions.push("t.status = ?");
      params.push(String(req.query.status).trim());
    }

    if (req.query.search && String(req.query.search).trim()) {
      const q = `%${String(req.query.search).trim()}%`;
      conditions.push(
        "(t.name LIKE ? OR t.mobile LIKE ? OR t.email LIKE ? OR t.property_number LIKE ?)"
      );
      params.push(q, q, q, q);
    }

    if (req.query.first_name && String(req.query.first_name).trim()) {
      conditions.push("t.first_name LIKE ?");
      params.push(`%${String(req.query.first_name).trim()}%`);
    }
    if (req.query.last_name && String(req.query.last_name).trim()) {
      conditions.push("t.last_name LIKE ?");
      params.push(`%${String(req.query.last_name).trim()}%`);
    }
    if (req.query.name && String(req.query.name).trim()) {
      conditions.push("t.name LIKE ?");
      params.push(`%${String(req.query.name).trim()}%`);
    }
    if (req.query.email && String(req.query.email).trim()) {
      conditions.push("t.email LIKE ?");
      params.push(`%${String(req.query.email).trim()}%`);
    }
    if (req.query.mobile && String(req.query.mobile).trim()) {
      conditions.push("t.mobile LIKE ?");
      params.push(`%${String(req.query.mobile).trim()}%`);
    }
    if (req.query.created_at && String(req.query.created_at).trim()) {
      conditions.push("DATE(t.created_at) = ?");
      params.push(String(req.query.created_at).trim());
    }
    if (req.query.deleted_at && String(req.query.deleted_at).trim()) {
      conditions.push("DATE(t.deleted_at) = ?");
      params.push(String(req.query.deleted_at).trim());
    }
    if (req.query.wp_number && String(req.query.wp_number).trim()) {
      conditions.push("t.wp_number LIKE ?");
      params.push(`%${String(req.query.wp_number).trim()}%`);
    }
    if (req.query.status_reason && String(req.query.status_reason).trim()) {
      conditions.push("t.status_reason LIKE ?");
      params.push(`%${String(req.query.status_reason).trim()}%`);
    }
    if (req.query.notes && String(req.query.notes).trim()) {
      conditions.push("t.notes LIKE ?");
      params.push(`%${String(req.query.notes).trim()}%`);
    }
    if (req.query.deleted_by && String(req.query.deleted_by).trim()) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users du WHERE du.id = t.deleted_by AND du.name LIKE ?)"
      );
      params.push(`%${String(req.query.deleted_by).trim()}%`);
    }
    if (req.query.updated_at && String(req.query.updated_at).trim()) {
      conditions.push("DATE(t.updated_at) = ?");
      params.push(String(req.query.updated_at).trim());
    }
    if (req.query.status_updated_at && String(req.query.status_updated_at).trim()) {
      conditions.push("DATE(t.status_updated_at) = ?");
      params.push(String(req.query.status_updated_at).trim());
    }
    if (req.query.created_by && String(req.query.created_by).trim()) {
      conditions.push("t.created_by_name LIKE ?");
      params.push(`%${String(req.query.created_by).trim()}%`);
    }
    if (req.query.updated_by && String(req.query.updated_by).trim()) {
      conditions.push("t.updated_by_name LIKE ?");
      params.push(`%${String(req.query.updated_by).trim()}%`);
    }
    if (req.query.move_in_date && String(req.query.move_in_date).trim()) {
      conditions.push("DATE(t.move_in_date) = ?");
      params.push(String(req.query.move_in_date).trim());
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const [rows] = await pool.query(
      `SELECT * FROM (${baseUnion}) AS t
       ${whereClause}
       ORDER BY t.id DESC`,
      params
    );

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Residents", {
      views: [{ state: "frozen", ySplit: 1 }],
    });

    worksheet.columns = [
      { header: "Sr. No.", key: "sr_no", width: 8 },
      { header: "Resident Code", key: "resident_code", width: 15 },
      { header: "Resident Name", key: "resident_name", width: 22 },
      { header: "Mobile Number", key: "mobile", width: 16 },
      { header: "Email Address", key: "email", width: 26 },
      { header: "Residential Address", key: "residential_address", width: 30 },
      { header: "Resident Status", key: "resident_status", width: 15 },
      { header: "Society Name", key: "society_name", width: 24 },
      { header: "Property Number", key: "property_number", width: 16 },
      { header: "Property Type", key: "property_type", width: 15 },
      { header: "Structure Name", key: "structure_name", width: 18 },
      { header: "Property Status", key: "property_status", width: 15 },
      { header: "Resident Type", key: "resident_type", width: 16 },
      { header: "Ownership Percentage", key: "ownership_percentage", width: 20 },
      { header: "Relationship", key: "relationship", width: 15 },
      { header: "Related To (Resident Name)", key: "related_to_name", width: 24 },
      { header: "Relationship Start Date", key: "rel_start_date", width: 20 },
      { header: "Relationship End Date", key: "rel_end_date", width: 20 },
      { header: "Relationship Status", key: "relation_status", width: 18 },
      { header: "Move-in Date", key: "move_in_date", width: 15 },
      { header: "Notes", key: "notes", width: 30 },
      { header: "Created Date", key: "created_date", width: 15 },
      { header: "Last Updated Date", key: "updated_date", width: 18 },
    ];

    const headerRow = worksheet.getRow(1);
    headerRow.font = { bold: true };
    worksheet.autoFilter = {
      from: "A1",
      to: "X1",
    };

    rows.forEach((r, idx) => {
      const ownershipPct =
        r.ownership_percentage !== null && r.ownership_percentage !== undefined
          ? `${Number(r.ownership_percentage)}%`
          : "";

      const row = worksheet.addRow({
        sr_no: idx + 1,
        resident_code: `RES-${r.id}`,
        resident_name: r.name || "",
        mobile: r.mobile ? String(r.mobile) : "",
        email: r.email || "",
        resident_status: formatReadableLabel(r.status),
        society_name: r.society_name || "",
        property_number: r.property_number || "",
        property_type: formatReadableLabel(r.property_type),
        structure_name: r.structure_name || "",
        property_status: formatReadableLabel(r.property_status),
        resident_type: RESIDENT_TYPE_LABELS[r.resident_type] || "",
        ownership_percentage: ownershipPct,
        relationship: formatReadableLabel(r.relationship),
        related_to_name: r.related_to_name || "",
        rel_start_date: formatDateDDMMYYYY(r.rel_start_date),
        rel_end_date: formatDateDDMMYYYY(r.rel_end_date),
        relation_status: formatReadableLabel(r.relation_status),
        move_in_date: formatDateDDMMYYYY(r.move_in_date),
        notes: r.notes || "",
        created_date: formatDateDDMMYYYY(r.created_at),
        updated_date: formatDateDDMMYYYY(r.updated_at),
      });

      const mobileCell = row.getCell("mobile");
      mobileCell.numFmt = "@";
    });

    const today = new Date().toISOString().slice(0, 10);
    const filename = `Society360_Residents_${today}.xlsx`;

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${filename}"`
    );

    await workbook.xlsx.write(res);
    return res.end();
  } catch (error) {
    console.error("Export residents error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const importResidents = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) return res.status(ctx.error.status).json({ success: false, message: ctx.error.message });

    const defaultSocietyId = ctx.societyId || parsePositiveInt(req.body?.society_id);

    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      return res.status(400).json({ success: false, message: "No rows provided for import" });
    }

    await conn.beginTransaction();
    let importedCount = 0;
    const errors = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      let societyId = defaultSocietyId || parsePositiveInt(row.society_id);
      if (!societyId && row.society) {
        const [socRows] = await conn.query(
          "SELECT id FROM societies WHERE name = ? AND deleted_at IS NULL LIMIT 1",
          [String(row.society).trim()]
        );
        if (socRows.length > 0) societyId = socRows[0].id;
      }
      if (!societyId) {
        errors.push({ row: i + 1, message: "Society ID or valid Society name is required" });
        continue;
      }
      const name = String(row.name || "").trim();
      const mobile = String(row.mobile || "").trim();
      const email = row.email ? String(row.email).trim() : null;
      const address = row.residential_address || row.address ? String(row.residential_address || row.address).trim() : null;
      const status = row.status === "inactive" ? "inactive" : "active";

      if (!name || !mobile) {
        errors.push({ row: i + 1, message: "Name and mobile are required" });
        continue;
      }

      const [dup] = await conn.query(
        "SELECT id FROM residents WHERE society_id = ? AND mobile = ? AND deleted_at IS NULL LIMIT 1",
        [societyId, mobile]
      );
      if (dup.length > 0) {
        errors.push({ row: i + 1, message: `Duplicate mobile ${mobile} in society` });
        continue;
      }

      const [result] = await conn.query(
        `INSERT INTO residents (society_id, name, mobile, email, residential_address, status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [societyId, name, mobile, email, address, status]
      );
      importedCount++;

      await conn.query(
        `INSERT INTO audit_logs (society_id, resident_id, action, entity_type, entity_id, description, new_values, performed_by)
         VALUES (?, ?, 'resident_imported', 'resident', ?, 'Resident imported via bulk import', ?, ?)`,
        [societyId, result.insertId, result.insertId, JSON.stringify({ name, mobile, status }), req.user?.userId ?? req.user?.id ?? null]
      );
    }

    await conn.commit();
    return res.json({
      success: true,
      message: `Imported ${importedCount} resident(s)${errors.length ? ` with ${errors.length} skipped` : ""}`,
      data: { importedCount, errors },
    });
  } catch (error) {
    await conn.rollback();
    console.error("Import residents error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  } finally {
    conn.release();
  }
};

export const checkDuplicateResident = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    const mobile = req.query.mobile ? String(req.query.mobile).trim() : "";
    const email = req.query.email ? String(req.query.email).trim() : "";
    const excludeId = parsePositiveInt(req.query.exclude_id);

    if (!mobile && !email) {
      return res.json({ success: true, data: [] });
    }

    const conditions = ["deleted_at IS NULL"];
    const params = [];

    if (societyId) {
      conditions.push("society_id = ?");
      params.push(societyId);
    }
    if (excludeId) {
      conditions.push("id != ?");
      params.push(excludeId);
    }

    const matchConds = [];
    if (mobile) {
      matchConds.push("mobile = ?");
      params.push(mobile);
    }
    if (email) {
      matchConds.push("email = ?");
      params.push(email);
    }
    conditions.push(`(${matchConds.join(" OR ")})`);

    const [rows] = await pool.query(
      `SELECT id, resident_code, name, mobile, email, status FROM residents WHERE ${conditions.join(" AND ")} LIMIT 5`,
      params
    );

    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Check duplicate resident error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const restoreResident = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({ success: false, message: ctx.error.message });
    }
    const residentId = parsePositiveInt(req.params.id);
    if (!residentId) {
      return res.status(400).json({ success: false, message: "Invalid resident ID" });
    }
    const { societyId, isSuperAdmin } = ctx;
    const [result] =
      isSuperAdmin && !societyId
        ? await pool.query(
          "UPDATE residents SET status = 'active', is_deleted = FALSE, deleted_at = NULL, deleted_by = NULL WHERE id = ? AND deleted_at IS NOT NULL",
          [residentId]
        )
        : await pool.query(
          "UPDATE residents SET status = 'active', is_deleted = FALSE, deleted_at = NULL, deleted_by = NULL WHERE id = ? AND society_id = ? AND deleted_at IS NOT NULL",
          [residentId, societyId]
        );
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: "Deleted resident not found" });
    }
    await logAudit(pool, {
      societyId,
      entityType: "resident",
      entityId: residentId,
      action: "restore",
      newStatus: "active",
      changedBy: req.user?.userId ?? req.user?.id ?? null,
    });

    return res.json({ success: true, message: "Resident restored successfully" });
  } catch (error) {
    console.error("Restore resident error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const getResidentOptions = async (req, res) => {
  try {
    const societyId = parsePositiveInt(req.query.society_id);
    const conditions = ["r.deleted_at IS NULL"];
    const params = [];

    if (societyId) {
      conditions.push("r.society_id = ?");
      params.push(societyId);
    }

    const [rows] = await pool.query(
      `SELECT r.id, r.society_id, r.resident_code, r.first_name, r.last_name,
              TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS name,
              r.mobile, r.status
       FROM residents r
       WHERE ${conditions.join(" AND ")}
       ORDER BY name ASC`,
      params
    );

    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Get resident options error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

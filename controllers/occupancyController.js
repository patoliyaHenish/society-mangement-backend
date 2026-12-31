import pool from "../config/db.js";

const parsePositiveInt = (value) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

const VALID_OCCUPANT_TYPES = [
  "owner",
  "tenant",
  "owner_family",
  "tenant_family",
  "other",
];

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
  const requestedSocietyId = parsePositiveInt(
    req.query?.society_id ?? req.body?.society_id
  );
  const societyId =
    isSuperAdmin && requestedSocietyId ? requestedSocietyId : user.society_id;

  if (!societyId && !isSuperAdmin) {
    return {
      error: {
        status: 403,
        message: "Forbidden: user is not associated with any society",
      },
    };
  }

  return { societyId: societyId || null, isSuperAdmin, userId };
};

const logOccupancyHistory = async (
  conn,
  { societyId, occupancyId, action, previousValues, newValues, reason, remarks, performedBy }
) => {
  await conn.query(
    `INSERT INTO property_occupancy_history
     (society_id, occupancy_id, action, previous_values, new_values, reason, remarks, performed_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      societyId,
      occupancyId,
      action,
      previousValues ? JSON.stringify(previousValues) : null,
      newValues ? JSON.stringify(newValues) : null,
      reason || null,
      remarks || null,
      performedBy || null,
    ]
  );
};

export const getOccupancies = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({
        success: false,
        message: scope.error.message,
      });
    }

    const page = Math.max(1, parsePositiveInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parsePositiveInt(req.query.limit) || 10));
    const offset = (page - 1) * limit;

    const search = String(req.query.search || "").trim();
    const mobile = String(req.query.mobile || "").trim();
    const propertyId = parsePositiveInt(req.query.property_id);
    const floorId = parsePositiveInt(req.query.floor_id);
    const occupancyScope = String(req.query.occupancy_scope || "").trim();
    const occupantType = String(req.query.occupant_type || "").trim();
    const status = String(req.query.status || "").trim();
    const startDate = String(req.query.start_date || "").trim();
    const endDate = String(req.query.end_date || "").trim();

    const conditions = ["1=1"];
    const params = [];

    if (scope.societyId) {
      conditions.push("po.society_id = ?");
      params.push(scope.societyId);
    }
    if (propertyId) {
      conditions.push("po.property_id = ?");
      params.push(propertyId);
    }
    if (floorId) {
      conditions.push("po.floor_id = ?");
      params.push(floorId);
    }
    if (occupancyScope === "whole_property") {
      conditions.push("po.floor_id IS NULL");
    } else if (occupancyScope === "floor") {
      conditions.push("po.floor_id IS NOT NULL");
    }
    if (occupantType && VALID_OCCUPANT_TYPES.includes(occupantType)) {
      conditions.push("po.occupant_type = ?");
      params.push(occupantType);
    }
    if (status === "active" || status === "inactive") {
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
    if (mobile) {
      conditions.push("r.mobile LIKE ?");
      params.push(`%${mobile}%`);
    }
    if (search) {
      const like = `%${search}%`;
      conditions.push(
        "(TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) LIKE ? OR r.mobile LIKE ? OR p.property_number LIKE ?)"
      );
      params.push(like, like, like);
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM property_occupants po
       INNER JOIN properties p ON po.property_id = p.id
       INNER JOIN residents r ON po.resident_id = r.id
       ${whereClause}`,
      params
    );
    const total = Number(countRows[0]?.total || 0);

    const [rows] = await pool.query(
      `SELECT
        po.*,
        CASE WHEN po.floor_id IS NULL THEN 'whole_property' ELSE 'floor' END AS occupancy_scope,
        p.property_number,
        p.property_type,
        ss.name AS structure_name,
        s.name AS society_name,
        s.society_code,
        pf.floor_name,
        pf.floor_number,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS resident_name,
        r.mobile AS resident_mobile,
        r.email AS resident_email,
        r.resident_code,
        TRIM(CONCAT_WS(' ', pr.first_name, NULLIF(pr.last_name, ''))) AS primary_resident_name
       FROM property_occupants po
       INNER JOIN properties p ON po.property_id = p.id
       LEFT JOIN society_structures ss ON p.structure_id = ss.id
       LEFT JOIN societies s ON po.society_id = s.id
       LEFT JOIN property_floors pf ON po.floor_id = pf.id
       INNER JOIN residents r ON po.resident_id = r.id
       LEFT JOIN residents pr ON po.primary_resident_id = pr.id
       ${whereClause}
       ORDER BY po.created_at DESC, po.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    const summaryWhere = scope.societyId ? "WHERE society_id = ?" : "";
    const summaryParams = scope.societyId ? [scope.societyId] : [];
    const [summaryRows] = await pool.query(
      `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
        SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END) AS inactive,
        SUM(CASE WHEN occupant_type = 'owner' AND status = 'active' THEN 1 ELSE 0 END) AS owners,
        SUM(CASE WHEN occupant_type = 'tenant' AND status = 'active' THEN 1 ELSE 0 END) AS tenants
       FROM property_occupants
       ${summaryWhere}`,
      summaryParams
    );

    return res.json({
      success: true,
      data: rows,
      summary: {
        total: Number(summaryRows[0]?.total || 0),
        active: Number(summaryRows[0]?.active || 0),
        inactive: Number(summaryRows[0]?.inactive || 0),
        owners: Number(summaryRows[0]?.owners || 0),
        tenants: Number(summaryRows[0]?.tenants || 0),
      },
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    console.error("getOccupancies error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch occupancy records",
    });
  }
};

export const getOccupancySummary = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({
        success: false,
        message: scope.error.message,
      });
    }
    const where = scope.societyId ? "WHERE society_id = ?" : "";
    const params = scope.societyId ? [scope.societyId] : [];
    const [rows] = await pool.query(
      `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
        SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END) AS inactive,
        SUM(CASE WHEN occupant_type = 'owner' AND status = 'active' THEN 1 ELSE 0 END) AS owners,
        SUM(CASE WHEN occupant_type = 'tenant' AND status = 'active' THEN 1 ELSE 0 END) AS tenants
       FROM property_occupants
       ${where}`,
      params
    );
    return res.json({
      success: true,
      data: {
        total: Number(rows[0]?.total || 0),
        active: Number(rows[0]?.active || 0),
        inactive: Number(rows[0]?.inactive || 0),
        owners: Number(rows[0]?.owners || 0),
        tenants: Number(rows[0]?.tenants || 0),
      },
    });
  } catch (error) {
    console.error("getOccupancySummary error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

export const getEligibleOwners = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({
        success: false,
        message: scope.error.message,
      });
    }
    const propertyId = parsePositiveInt(req.query.property_id);
    const floorId = parsePositiveInt(req.query.floor_id);
    if (!propertyId) {
      return res.status(400).json({ success: false, message: "property_id is required" });
    }

    const conditions = ["po.property_id = ?", "po.status = 'active'"];
    const params = [propertyId];
    if (scope.societyId) {
      conditions.push("po.society_id = ?");
      params.push(scope.societyId);
    }
    if (floorId) {
      conditions.push("po.floor_id = ?");
      params.push(floorId);
    } else {
      conditions.push("po.floor_id IS NULL");
    }

    const [rows] = await pool.query(
      `SELECT DISTINCT r.id, r.resident_code,
              TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS name,
              r.mobile, po.ownership_type, po.floor_id
       FROM property_owners po
       INNER JOIN residents r ON po.resident_id = r.id
       WHERE ${conditions.join(" AND ")} AND r.deleted_at IS NULL
       ORDER BY name ASC`,
      params
    );

    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("getEligibleOwners error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

export const getEligibleTenants = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({
        success: false,
        message: scope.error.message,
      });
    }
    const propertyId = parsePositiveInt(req.query.property_id);
    const floorId = parsePositiveInt(req.query.floor_id);
    if (!propertyId) {
      return res.status(400).json({ success: false, message: "property_id is required" });
    }

    const conditions = ["pt.property_id = ?", "pt.status = 'active'"];
    const params = [propertyId];
    if (scope.societyId) {
      conditions.push("pt.society_id = ?");
      params.push(scope.societyId);
    }
    if (floorId) {
      conditions.push("pt.floor_id = ?");
      params.push(floorId);
    } else {
      conditions.push("pt.floor_id IS NULL");
    }

    const [rows] = await pool.query(
      `SELECT DISTINCT r.id, r.resident_code,
              TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS name,
              r.mobile, pt.tenant_type, pt.floor_id
       FROM property_tenants pt
       INNER JOIN residents r ON pt.resident_id = r.id
       WHERE ${conditions.join(" AND ")} AND r.deleted_at IS NULL
       ORDER BY name ASC`,
      params
    );

    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("getEligibleTenants error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

export const getOccupancyById = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({
        success: false,
        message: scope.error.message,
      });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: "Invalid occupancy ID" });

    const conditions = ["po.id = ?"];
    const params = [id];
    if (scope.societyId) {
      conditions.push("po.society_id = ?");
      params.push(scope.societyId);
    }

    const [rows] = await pool.query(
      `SELECT
        po.*,
        CASE WHEN po.floor_id IS NULL THEN 'whole_property' ELSE 'floor' END AS occupancy_scope,
        p.property_number, p.property_type,
        ss.name AS structure_name,
        s.name AS society_name, s.society_code,
        pf.floor_name, pf.floor_number,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS resident_name,
        r.mobile AS resident_mobile, r.email AS resident_email, r.resident_code,
        TRIM(CONCAT_WS(' ', pr.first_name, NULLIF(pr.last_name, ''))) AS primary_resident_name
       FROM property_occupants po
       INNER JOIN properties p ON po.property_id = p.id
       LEFT JOIN society_structures ss ON p.structure_id = ss.id
       LEFT JOIN societies s ON po.society_id = s.id
       LEFT JOIN property_floors pf ON po.floor_id = pf.id
       INNER JOIN residents r ON po.resident_id = r.id
       LEFT JOIN residents pr ON po.primary_resident_id = pr.id
       WHERE ${conditions.join(" AND ")}
       LIMIT 1`,
      params
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: "Occupancy record not found" });
    }

    const [history] = await pool.query(
      `SELECT h.*, u.name AS performed_by_name
       FROM property_occupancy_history h
       LEFT JOIN users u ON h.performed_by = u.id
       WHERE h.occupancy_id = ?
       ORDER BY h.created_at DESC, h.id DESC`,
      [id]
    );

    return res.json({ success: true, data: rows[0], history });
  } catch (error) {
    console.error("getOccupancyById error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

export const getOccupancyHistory = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({
        success: false,
        message: scope.error.message,
      });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: "Invalid occupancy ID" });

    const [existing] = await pool.query(
      "SELECT id, society_id FROM property_occupants WHERE id = ? LIMIT 1",
      [id]
    );
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: "Occupancy record not found" });
    }
    if (scope.societyId && existing[0].society_id !== scope.societyId) {
      return res.status(403).json({ success: false, message: "Forbidden: cross-society access denied" });
    }

    const [history] = await pool.query(
      `SELECT h.*, u.name AS performed_by_name
       FROM property_occupancy_history h
       LEFT JOIN users u ON h.performed_by = u.id
       WHERE h.occupancy_id = ?
       ORDER BY h.created_at DESC, h.id DESC`,
      [id]
    );

    return res.json({ success: true, data: history });
  } catch (error) {
    console.error("getOccupancyHistory error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

export const createOccupancy = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({
        success: false,
        message: scope.error.message,
      });
    }

    const {
      society_id,
      property_id,
      occupancy_scope = "whole_property",
      floor_id = null,
      resident_id,
      primary_resident_id = null,
      occupant_type,
      start_date,
      end_date = null,
      relationship_to_primary_occupant = null,
      remarks = null,
    } = req.body || {};

    const societyId = scope.isSuperAdmin
      ? parsePositiveInt(society_id) || scope.societyId
      : scope.societyId;
    const propertyId = parsePositiveInt(property_id);
    const residentId = parsePositiveInt(resident_id);
    const primaryResidentId = parsePositiveInt(primary_resident_id);
    const parsedFloorId =
      occupancy_scope === "whole_property" ? null : parsePositiveInt(floor_id);

    if (!societyId || !propertyId || !residentId || !occupant_type || !start_date) {
      return res.status(400).json({
        success: false,
        message:
          "society_id, property_id, resident_id, occupant_type, and start_date are required",
      });
    }

    if (!VALID_OCCUPANT_TYPES.includes(occupant_type)) {
      return res.status(400).json({
        success: false,
        message: "Invalid occupant_type",
      });
    }

    if (occupancy_scope === "floor" && !parsedFloorId) {
      return res.status(400).json({
        success: false,
        message: "Please select a floor for floor-level occupancy",
      });
    }

    if (end_date && end_date < start_date) {
      return res.status(400).json({
        success: false,
        message: "End date cannot be earlier than start date",
      });
    }

    await conn.beginTransaction();

    // Validate property & resident
    const [propRows] = await conn.query(
      "SELECT id FROM properties WHERE id = ? AND society_id = ? LIMIT 1",
      [propertyId, societyId]
    );
    if (propRows.length === 0) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: "Selected property does not belong to this society",
      });
    }

    const [resRows] = await conn.query(
      "SELECT id FROM residents WHERE id = ? AND society_id = ? AND deleted_at IS NULL LIMIT 1",
      [residentId, societyId]
    );
    if (resRows.length === 0) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: "Selected resident does not belong to this society",
      });
    }

    // Validate floor if specified
    if (parsedFloorId !== null) {
      const [floorRows] = await conn.query(
        "SELECT id, status FROM property_floors WHERE id = ? AND society_id = ? AND property_id = ? LIMIT 1",
        [parsedFloorId, societyId, propertyId]
      );
      if (floorRows.length === 0) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: "Selected floor does not belong to this property",
        });
      }
      if (floorRows[0].status !== "active") {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: "Only active floors are available for occupancy",
        });
      }
    }

    // Validate ownership / tenancy relationship
    if (occupant_type === "owner") {
      const [ownerRows] = parsedFloorId
        ? await conn.query(
            "SELECT id FROM property_owners WHERE society_id = ? AND property_id = ? AND floor_id = ? AND resident_id = ? AND status = 'active' LIMIT 1",
            [societyId, propertyId, parsedFloorId, residentId]
          )
        : await conn.query(
            "SELECT id FROM property_owners WHERE society_id = ? AND property_id = ? AND floor_id IS NULL AND resident_id = ? AND status = 'active' LIMIT 1",
            [societyId, propertyId, residentId]
          );
      if (ownerRows.length === 0) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message:
            "Selected resident does not have an active ownership record for this property/floor",
        });
      }
    } else if (occupant_type === "tenant") {
      const [tenantRows] = parsedFloorId
        ? await conn.query(
            "SELECT id FROM property_tenants WHERE society_id = ? AND property_id = ? AND floor_id = ? AND resident_id = ? AND status = 'active' LIMIT 1",
            [societyId, propertyId, parsedFloorId, residentId]
          )
        : await conn.query(
            "SELECT id FROM property_tenants WHERE society_id = ? AND property_id = ? AND floor_id IS NULL AND resident_id = ? AND status = 'active' LIMIT 1",
            [societyId, propertyId, residentId]
          );
      if (tenantRows.length === 0) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message:
            "Selected resident does not have an active tenancy record for this property/floor",
        });
      }
    }

    // Conflict prevention: whole property vs floor level + duplicate active resident
    const [activeOccupants] = await conn.query(
      `SELECT id, floor_id, resident_id
       FROM property_occupants
       WHERE society_id = ? AND property_id = ? AND status = 'active'
       FOR UPDATE`,
      [societyId, propertyId]
    );

    if (parsedFloorId === null && activeOccupants.some((o) => o.floor_id !== null)) {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        message:
          "Cannot assign whole-property occupancy while active floor-level occupants exist",
      });
    }
    if (parsedFloorId !== null && activeOccupants.some((o) => o.floor_id === null)) {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        message:
          "Cannot assign floor-level occupancy while active whole-property occupancy exists",
      });
    }

    const dupActive = activeOccupants.find(
      (o) =>
        Number(o.resident_id) === residentId &&
        (parsedFloorId === null ? o.floor_id === null : Number(o.floor_id) === parsedFloorId)
    );
    if (dupActive) {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        message: "This resident is already registered as an active occupant for this scope",
      });
    }

    const [result] = await conn.query(
      `INSERT INTO property_occupants
       (society_id, property_id, floor_id, resident_id, primary_resident_id, occupant_type, start_date, end_date, relationship_to_primary_occupant, remarks, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
      [
        societyId,
        propertyId,
        parsedFloorId,
        residentId,
        primaryResidentId,
        occupant_type,
        start_date,
        end_date || null,
        relationship_to_primary_occupant
          ? String(relationship_to_primary_occupant).trim()
          : null,
        remarks ? String(remarks).trim() : null,
      ]
    );

    await logOccupancyHistory(conn, {
      societyId,
      occupancyId: result.insertId,
      action: "created",
      previousValues: null,
      newValues: {
        property_id: propertyId,
        floor_id: parsedFloorId,
        resident_id: residentId,
        primary_resident_id: primaryResidentId,
        occupant_type,
        start_date,
        end_date: end_date || null,
        status: "active",
      },
      reason: "Occupant Added",
      remarks: remarks ? String(remarks).trim() : null,
      performedBy: scope.userId,
    });

    await conn.commit();

    const [created] = await pool.query(
      "SELECT * FROM property_occupants WHERE id = ? LIMIT 1",
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: "Occupant added successfully",
      data: created[0],
    });
  } catch (error) {
    await conn.rollback();
    console.error("createOccupancy error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  } finally {
    conn.release();
  }
};

export const updateOccupancy = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({
        success: false,
        message: scope.error.message,
      });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: "Invalid occupancy ID" });

    const body = req.body || {};
    await conn.beginTransaction();

    const [existingRows] = await conn.query(
      "SELECT * FROM property_occupants WHERE id = ? LIMIT 1 FOR UPDATE",
      [id]
    );
    if (existingRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, message: "Occupancy record not found" });
    }
    const existing = existingRows[0];
    if (scope.societyId && existing.society_id !== scope.societyId) {
      await conn.rollback();
      return res.status(403).json({ success: false, message: "Forbidden: cross-society access denied" });
    }

    const nextStartDate = body.start_date || existing.start_date;
    const nextEndDate = body.end_date !== undefined ? body.end_date || null : existing.end_date;
    const nextRelationship =
      body.relationship_to_primary_occupant !== undefined
        ? body.relationship_to_primary_occupant
          ? String(body.relationship_to_primary_occupant).trim()
          : null
        : existing.relationship_to_primary_occupant;
    const nextRemarks =
      body.remarks !== undefined
        ? body.remarks
          ? String(body.remarks).trim()
          : null
        : existing.remarks;

    await conn.query(
      `UPDATE property_occupants SET
        start_date = ?,
        end_date = ?,
        relationship_to_primary_occupant = ?,
        remarks = ?
       WHERE id = ?`,
      [nextStartDate, nextEndDate, nextRelationship, nextRemarks, id]
    );

    await logOccupancyHistory(conn, {
      societyId: existing.society_id,
      occupancyId: id,
      action: "updated",
      previousValues: {
        start_date: existing.start_date,
        end_date: existing.end_date,
        relationship_to_primary_occupant: existing.relationship_to_primary_occupant,
        remarks: existing.remarks,
      },
      newValues: {
        start_date: nextStartDate,
        end_date: nextEndDate,
        relationship_to_primary_occupant: nextRelationship,
        remarks: nextRemarks,
      },
      reason: "Occupant Updated",
      remarks: nextRemarks,
      performedBy: scope.userId,
    });

    await conn.commit();
    return res.json({ success: true, message: "Occupancy updated successfully" });
  } catch (error) {
    await conn.rollback();
    console.error("updateOccupancy error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  } finally {
    conn.release();
  }
};

export const moveOutOccupant = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({
        success: false,
        message: scope.error.message,
      });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: "Invalid occupancy ID" });

    const { end_date, reason = "Moved Out", remarks = null } = req.body || {};
    if (!end_date) {
      return res.status(400).json({
        success: false,
        message: "Actual move-out date is required",
      });
    }

    await conn.beginTransaction();

    const [existingRows] = await conn.query(
      "SELECT * FROM property_occupants WHERE id = ? LIMIT 1 FOR UPDATE",
      [id]
    );
    if (existingRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, message: "Occupancy record not found" });
    }
    const existing = existingRows[0];
    if (scope.societyId && existing.society_id !== scope.societyId) {
      await conn.rollback();
      return res.status(403).json({ success: false, message: "Forbidden: cross-society access denied" });
    }

    await conn.query(
      "UPDATE property_occupants SET status = 'inactive', end_date = ?, remarks = COALESCE(?, remarks) WHERE id = ?",
      [end_date, remarks ? String(remarks).trim() : null, id]
    );

    await logOccupancyHistory(conn, {
      societyId: existing.society_id,
      occupancyId: id,
      action: "moved_out",
      previousValues: { status: existing.status, end_date: existing.end_date },
      newValues: { status: "inactive", end_date },
      reason: String(reason || "Moved Out").trim(),
      remarks: remarks ? String(remarks).trim() : null,
      performedBy: scope.userId,
    });

    await conn.commit();
    return res.json({ success: true, message: "Occupant moved out successfully" });
  } catch (error) {
    await conn.rollback();
    console.error("moveOutOccupant error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  } finally {
    conn.release();
  }
};

export const changeOccupancyStatus = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({
        success: false,
        message: scope.error.message,
      });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: "Invalid occupancy ID" });

    const { status, remarks = null } = req.body || {};
    if (status !== "active" && status !== "inactive") {
      return res.status(400).json({ success: false, message: "Invalid status" });
    }

    await conn.beginTransaction();

    const [existingRows] = await conn.query(
      "SELECT * FROM property_occupants WHERE id = ? LIMIT 1 FOR UPDATE",
      [id]
    );
    if (existingRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, message: "Occupancy record not found" });
    }
    const existing = existingRows[0];
    if (scope.societyId && existing.society_id !== scope.societyId) {
      await conn.rollback();
      return res.status(403).json({ success: false, message: "Forbidden: cross-society access denied" });
    }

    if (status === "active" && existing.status !== "active") {
      const [otherActive] = await conn.query(
        `SELECT id, floor_id, resident_id
         FROM property_occupants
         WHERE society_id = ? AND property_id = ? AND status = 'active' AND id != ?
         FOR UPDATE`,
        [existing.society_id, existing.property_id, id]
      );
      if (existing.floor_id === null && otherActive.some((o) => o.floor_id !== null)) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          message:
            "Cannot reactivate whole-property occupancy while active floor-level occupants exist",
        });
      }
      if (existing.floor_id !== null && otherActive.some((o) => o.floor_id === null)) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          message:
            "Cannot reactivate floor-level occupancy while active whole-property occupancy exists",
        });
      }
    }

    await conn.query(
      "UPDATE property_occupants SET status = ? WHERE id = ?",
      [status, id]
    );

    await logOccupancyHistory(conn, {
      societyId: existing.society_id,
      occupancyId: id,
      action: "status_changed",
      previousValues: { status: existing.status },
      newValues: { status },
      reason: `Status changed to ${status}`,
      remarks: remarks ? String(remarks).trim() : null,
      performedBy: scope.userId,
    });

    await conn.commit();
    return res.json({ success: true, message: "Occupancy status updated successfully" });
  } catch (error) {
    await conn.rollback();
    console.error("changeOccupancyStatus error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  } finally {
    conn.release();
  }
};

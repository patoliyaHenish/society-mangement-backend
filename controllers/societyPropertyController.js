import { handleServerError } from "../utils/erroHandler.js";
import pool from "../config/db.js";
import { recordStatusHistory, logAudit } from "../utils/statusHistory.js";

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

  if (!isSuperAdmin && societyRows[0].status !== "active") {
    return {
      error: {
        status: 403,
        message: "Forbidden: society is not active",
      },
    };
  }

  return { societyId: societyRows[0].id, isSuperAdmin };
};

const getStructureHierarchy = async (societyId, structureId) => {
  const hierarchy = [];
  let currentId = structureId;
  const visited = new Set();

  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const [rows] = await pool.query(
      `SELECT id, parent_id, name, structure_type, status
       FROM society_structures
       WHERE id = ? AND society_id = ?
       LIMIT 1`,
      [currentId, societyId]
    );
    if (rows.length === 0) break;
    hierarchy.unshift(rows[0]);
    currentId = rows[0].parent_id;
  }

  return hierarchy;
};

const getPropertyFloors = async (conn, societyId, propertyId, activeOnly = false) => {
  const [rows] = await conn.query(
    `SELECT id, society_id, property_id, floor_name, floor_number, display_order, status, created_at, updated_at
     FROM property_floors
     WHERE society_id = ? AND property_id = ? ${activeOnly ? "AND status = 'active'" : ""}
     ORDER BY COALESCE(floor_number, display_order) ASC, display_order ASC, id ASC`,
    [societyId, propertyId]
  );
  return rows;
};

export const getPropertyFloorsByPropertyId = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const propertyId = parsePositiveInt(req.params.id);
    if (!propertyId) {
      return res.status(400).json({
        success: false,
        message: "Invalid property ID",
      });
    }

    const [propRows] = ctx.isSuperAdmin && !ctx.societyId
      ? await pool.query("SELECT id, society_id FROM properties WHERE id = ? LIMIT 1", [propertyId])
      : await pool.query("SELECT id, society_id FROM properties WHERE id = ? AND society_id = ? LIMIT 1", [propertyId, ctx.societyId]);

    if (propRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Property not found",
      });
    }

    const activeOnly = String(req.query.active_only || "").toLowerCase() === "true";
    const floors = await getPropertyFloors(pool, propRows[0].society_id, propertyId, activeOnly);

    return res.json({
      success: true,
      data: floors,
    });
  } catch (error) {
    console.error("Get property floors error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

const syncPropertyFloors = async (conn, societyId, propertyId, floors = []) => {
  const normalized = [];
  const seenNames = new Set();
  const seenNumbers = new Set();

  for (let i = 0; i < floors.length; i += 1) {
    const item = floors[i] || {};
    const floorName = String(item.floor_name || "").trim();
    if (!floorName) continue;
    const key = floorName.toLowerCase();
    if (seenNames.has(key)) {
      const err = new Error("Duplicate floor names are not allowed within the same property");
      err.statusCode = 400;
      throw err;
    }
    seenNames.add(key);

    const hasFloorNumber =
      item.floor_number !== null && item.floor_number !== undefined && item.floor_number !== "";
    const floorNumber = hasFloorNumber ? Number(item.floor_number) : null;
    if (hasFloorNumber) {
      if (!Number.isInteger(floorNumber)) {
        const err = new Error("Floor number must be an integer");
        err.statusCode = 400;
        throw err;
      }
      if (seenNumbers.has(floorNumber)) {
        const err = new Error("Duplicate floor numbers are not allowed within the same property");
        err.statusCode = 400;
        throw err;
      }
      seenNumbers.add(floorNumber);
    }

    const status = item.status === "inactive" ? "inactive" : "active";

    normalized.push({
      id: parsePositiveInt(item.id),
      floor_name: floorName,
      floor_number: floorNumber,
      display_order: Number.isInteger(Number(item.display_order))
        ? Number(item.display_order)
        : i,
      status,
    });
  }

  const [existingRows] = await conn.query(
    "SELECT id FROM property_floors WHERE society_id = ? AND property_id = ?",
    [societyId, propertyId]
  );
  const existingIds = new Set(existingRows.map((r) => r.id));
  const keepIds = normalized
    .map((f) => f.id)
    .filter((id) => id && existingIds.has(id));

  if (keepIds.length > 0) {
    await conn.query(
      `DELETE FROM property_floors
       WHERE society_id = ? AND property_id = ? AND id NOT IN (${keepIds.map(() => "?").join(",")})`,
      [societyId, propertyId, ...keepIds]
    );
  } else {
    await conn.query(
      "DELETE FROM property_floors WHERE society_id = ? AND property_id = ?",
      [societyId, propertyId]
    );
  }

  for (const floor of normalized) {
    if (floor.id && existingIds.has(floor.id)) {
      await conn.query(
        `UPDATE property_floors
         SET floor_name = ?, floor_number = ?, display_order = ?, status = ?
         WHERE id = ? AND society_id = ? AND property_id = ?`,
        [floor.floor_name, floor.floor_number, floor.display_order, floor.status, floor.id, societyId, propertyId]
      );
    } else {
      await conn.query(
        `INSERT INTO property_floors (society_id, property_id, floor_name, floor_number, display_order, status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [societyId, propertyId, floor.floor_name, floor.floor_number, floor.display_order, floor.status]
      );
    }
  }
};

export const getSocietyProperties = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, parseInt(req.query.limit, 10) || 10);
    const offset = (page - 1) * limit;

    const showDeleted = req.query.show_deleted === "true";
    const conditions = [
      showDeleted ? "p.deleted_at IS NOT NULL" : "p.deleted_at IS NULL",
    ];
    const params = [];

    if (req.query.deleted_at && String(req.query.deleted_at).trim()) {
      conditions.push("DATE(p.deleted_at) = ?");
      params.push(String(req.query.deleted_at).trim());
    }
    if (req.query.notes && String(req.query.notes).trim()) {
      conditions.push("p.notes LIKE ?");
      params.push(`%${String(req.query.notes).trim()}%`);
    }
    if (req.query.status_updated_by && String(req.query.status_updated_by).trim()) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users su WHERE su.id = p.status_updated_by AND su.name LIKE ?)"
      );
      params.push(`%${String(req.query.status_updated_by).trim()}%`);
    }
    if (req.query.created_by && String(req.query.created_by).trim()) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users cu WHERE cu.id = p.created_by AND cu.name LIKE ?)"
      );
      params.push(`%${String(req.query.created_by).trim()}%`);
    }
    if (req.query.updated_by && String(req.query.updated_by).trim()) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users uu WHERE uu.id = p.updated_by AND uu.name LIKE ?)"
      );
      params.push(`%${String(req.query.updated_by).trim()}%`);
    }
    if (req.query.deleted_by && String(req.query.deleted_by).trim()) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users du WHERE du.id = p.deleted_by AND du.name LIKE ?)"
      );
      params.push(`%${String(req.query.deleted_by).trim()}%`);
    }

    if (societyId) {
      conditions.push("p.society_id = ?");
      params.push(societyId);
    }

    if (req.query.society_code && String(req.query.society_code).trim()) {
      conditions.push("soc.society_code LIKE ?");
      params.push(`%${String(req.query.society_code).trim()}%`);
    }

    const search = req.query.property_number ?? req.query.search;
    if (search && String(search).trim()) {
      conditions.push("p.property_number LIKE ?");
      params.push(`%${String(search).trim()}%`);
    }

    if (req.query.property_type && String(req.query.property_type).trim()) {
      conditions.push("p.property_type = ?");
      params.push(String(req.query.property_type).trim());
    }

    if (req.query.bhk_type && String(req.query.bhk_type).trim()) {
      const bhkVal = String(req.query.bhk_type).trim();
      if (bhkVal.toLowerCase() === "none") {
        conditions.push("p.bhk_type IS NULL");
      } else {
        conditions.push("LOWER(TRIM(p.bhk_type)) = LOWER(?)");
        params.push(bhkVal);
      }
    }

    if (req.query.floor_name && String(req.query.floor_name).trim()) {
      const floorVal = String(req.query.floor_name).trim();
      if (floorVal.toLowerCase() === "none") {
        conditions.push(
          "NOT EXISTS (SELECT 1 FROM property_floors pf WHERE pf.property_id = p.id)"
        );
      } else {
        conditions.push(
          "EXISTS (SELECT 1 FROM property_floors pf WHERE pf.property_id = p.id AND LOWER(TRIM(pf.floor_name)) LIKE LOWER(?))"
        );
        params.push(`%${floorVal}%`);
      }
    }

    if (req.query.floor_name && String(req.query.floor_name).trim()) {
      const floorVal = String(req.query.floor_name).trim();
      if (floorVal.toLowerCase() === "none") {
        conditions.push(
          "NOT EXISTS (SELECT 1 FROM property_floors pf WHERE pf.property_id = p.id)"
        );
      } else {
        conditions.push(
          "EXISTS (SELECT 1 FROM property_floors pf WHERE pf.property_id = p.id AND LOWER(TRIM(pf.floor_name)) LIKE LOWER(?))"
        );
        params.push(`%${floorVal}%`);
      }
    }

    if (req.query.area !== undefined && String(req.query.area).trim() !== "") {
      const areaStr = String(req.query.area).trim();
      conditions.push("CAST(p.area AS CHAR) LIKE ?");
      params.push(`%${areaStr}%`);
    }

    if (req.query.area_unit && String(req.query.area_unit).trim()) {
      conditions.push("p.area_unit = ?");
      params.push(String(req.query.area_unit).trim());
    }

    if (req.query.structure_id !== undefined && req.query.structure_id !== "") {
      const structureId = parsePositiveInt(req.query.structure_id);
      if (!structureId) {
        return res.status(400).json({
          success: false,
          message: "Invalid structure_id filter",
        });
      }
      conditions.push("p.structure_id = ?");
      params.push(structureId);
    }

    if (req.query.property_status && String(req.query.property_status).trim()) {
      conditions.push("p.property_status = ?");
      params.push(String(req.query.property_status).trim());
    }

    if (req.query.created_at && String(req.query.created_at).trim()) {
      conditions.push("DATE(p.created_at) = ?");
      params.push(String(req.query.created_at).trim());
    }

    if (req.query.updated_at && String(req.query.updated_at).trim()) {
      conditions.push("DATE(p.updated_at) = ?");
      params.push(String(req.query.updated_at).trim());
    }
    if (req.query.status_updated_at && String(req.query.status_updated_at).trim()) {
      conditions.push("DATE(p.status_updated_at) = ?");
      params.push(String(req.query.status_updated_at).trim());
    }

    const whereClause = conditions.length > 0 ? conditions.join(" AND ") : "1=1";

    const allowedSortColumns = {
      property_number: "p.property_number",
      property_type: "p.property_type",
      area: "p.area",
      property_status: "p.property_status",
      created_at: "p.created_at",
      updated_at: "p.updated_at",
    };
    const sortCol =
      allowedSortColumns[String(req.query.sort_by || "")] || "p.id";
    const sortDir =
      String(req.query.sort_order || "").toUpperCase() === "ASC"
        ? "ASC"
        : "DESC";

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM properties p
       LEFT JOIN societies soc ON p.society_id = soc.id
       WHERE ${whereClause}`,
      params
    );
    const total = countRows[0]?.total || 0;

    const [rows] = await pool.query(
      `SELECT p.id, p.society_id, soc.name AS society_name, soc.society_code, soc.theme_color AS society_theme_color,
              p.structure_id, st.name AS structure_name, st.structure_type,
              p.property_number, p.property_type, p.bhk_type, p.area, p.area_unit,
              p.property_status, p.hold_reason, p.hold_at,
              p.notes, p.status_updated_at, p.status_updated_by, su.name AS status_updated_by_name,
              p.created_by, cu.name AS created_by_name,
              p.updated_by, uu.name AS updated_by_name,
              p.deleted_at, p.deleted_by, du.name AS deleted_by_name,
              p.created_at, p.updated_at
       FROM properties p
       LEFT JOIN societies soc ON p.society_id = soc.id
       LEFT JOIN society_structures st ON p.structure_id = st.id
       LEFT JOIN users su ON p.status_updated_by = su.id
       LEFT JOIN users cu ON p.created_by = cu.id
       LEFT JOIN users uu ON p.updated_by = uu.id
       LEFT JOIN users du ON p.deleted_by = du.id
       WHERE ${whereClause}
       ORDER BY ${sortCol} ${sortDir}
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    let dataRows = rows;
    if (rows.length > 0) {
      const propertyIds = rows.map((r) => r.id);
      const [floorRows] = await pool.query(
        `SELECT id, society_id, property_id, floor_name, display_order
         FROM property_floors
         WHERE property_id IN (${propertyIds.map(() => "?").join(",")})
         ORDER BY display_order ASC, id ASC`,
        propertyIds
      );
      const floorsByProperty = new Map();
      for (const f of floorRows) {
        if (!floorsByProperty.has(f.property_id)) {
          floorsByProperty.set(f.property_id, []);
        }
        floorsByProperty.get(f.property_id).push(f);
      }
      dataRows = rows.map((r) => ({
        ...r,
        floors: floorsByProperty.get(r.id) || [],
      }));
    }

    return res.json({
      success: true,
      data: dataRows,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    console.error("Get society properties error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const getSocietyPropertyById = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const propertyId = parsePositiveInt(req.params.id);
    if (!propertyId) {
      return res.status(400).json({
        success: false,
        message: "Invalid property ID",
      });
    }

    const { societyId, isSuperAdmin } = ctx;
    const [rows] =
      isSuperAdmin && !societyId
        ? await pool.query(
            `SELECT p.*, soc.name AS society_name, soc.society_code, soc.theme_color AS society_theme_color,
                    st.name AS structure_name, st.structure_type,
                    su.name AS status_updated_by_name,
                    cu.name AS created_by_name,
                    uu.name AS updated_by_name
             FROM properties p
             LEFT JOIN societies soc ON p.society_id = soc.id
             LEFT JOIN society_structures st ON p.structure_id = st.id
             LEFT JOIN users su ON p.status_updated_by = su.id
             LEFT JOIN users cu ON p.created_by = cu.id
             LEFT JOIN users uu ON p.updated_by = uu.id
             WHERE p.id = ?
             LIMIT 1`,
            [propertyId]
          )
        : await pool.query(
            `SELECT p.*, soc.name AS society_name, soc.society_code, soc.theme_color AS society_theme_color,
                    st.name AS structure_name, st.structure_type,
                    su.name AS status_updated_by_name,
                    cu.name AS created_by_name,
                    uu.name AS updated_by_name
             FROM properties p
             LEFT JOIN societies soc ON p.society_id = soc.id
             LEFT JOIN society_structures st ON p.structure_id = st.id
             LEFT JOIN users su ON p.status_updated_by = su.id
             LEFT JOIN users cu ON p.created_by = cu.id
             LEFT JOIN users uu ON p.updated_by = uu.id
             WHERE p.id = ? AND p.society_id = ?
             LIMIT 1`,
            [propertyId, societyId]
          );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Property not found",
      });
    }

    const property = rows[0];
    const [structure_hierarchy, floors] = await Promise.all([
      property.structure_id
        ? getStructureHierarchy(property.society_id, property.structure_id)
        : Promise.resolve([]),
      getPropertyFloors(pool, property.society_id, property.id),
    ]);

    return res.json({
      success: true,
      data: {
        ...property,
        structure_hierarchy,
        floors,
      },
    });
  } catch (error) {
    console.error("Get society property by ID error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const createSocietyProperty = async (req, res) => {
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
      structure_id = null,
      property_number,
      property_type,
      bhk_type = null,
      area = null,
      area_unit = "sq_ft",
      property_status = "active",
      hold_reason = null,
      notes = null,
      floors = [],
    } = req.body;

    const isIndividualFloorType = ["row_house", "bungalow"].includes(property_type);
    const finalStructureId = structure_id;

    if (finalStructureId !== null && finalStructureId !== undefined) {
      const [structureRows] = await pool.query(
        "SELECT id, status FROM society_structures WHERE id = ? AND society_id = ? LIMIT 1",
        [finalStructureId, societyId]
      );
      if (structureRows.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Structure not found in the selected society",
        });
      }
      if (structureRows[0].status !== "active") {
        return res.status(400).json({
          success: false,
          message: "Selected structure is inactive",
        });
      }
    }

    const [dupRows] = await pool.query(
      "SELECT id FROM properties WHERE society_id = ? AND LOWER(property_number) = LOWER(?) LIMIT 1",
      [societyId, property_number.trim()]
    );
    if (dupRows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Property number already exists in this society",
      });
    }

    const isHold = property_status === "on_hold";
    const finalHoldReason = isHold ? hold_reason?.trim() || null : null;
    const bhkEligible = ["flat", "row_house", "bungalow"].includes(property_type);
    const finalBhkType = bhkEligible && bhk_type ? bhk_type.trim() : null;

    const conn = await pool.getConnection();
    let insertedId;
    try {
      await conn.beginTransaction();

      const [result] = await conn.query(
        `INSERT INTO properties
         (society_id, structure_id, property_number, property_type, bhk_type, area, area_unit, property_status, hold_reason, hold_at, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ${isHold ? "NOW()" : "NULL"}, ?, ?)`,
        [
          societyId,
          finalStructureId,
          property_number.trim(),
          property_type,
          finalBhkType,
          area,
          area_unit,
          property_status,
          finalHoldReason,
          notes ? notes.trim() : null,
          req.user?.userId ?? req.user?.id ?? null,
        ]
      );
      insertedId = result.insertId;

      if (isIndividualFloorType && Array.isArray(floors) && floors.length > 0) {
        await syncPropertyFloors(conn, societyId, insertedId, floors);
      }

      await conn.commit();
    } catch (txError) {
      await conn.rollback();
      if (txError.statusCode) {
        return res.status(txError.statusCode).json({
          success: false,
          message: txError.message,
        });
      }
      throw txError;
    } finally {
      conn.release();
    }

    const [createdRows] = await pool.query(
      `SELECT p.*, soc.name AS society_name, soc.society_code, soc.theme_color AS society_theme_color,
              st.name AS structure_name, st.structure_type
       FROM properties p
       LEFT JOIN societies soc ON p.society_id = soc.id
       LEFT JOIN society_structures st ON p.structure_id = st.id
       WHERE p.id = ?
       LIMIT 1`,
      [insertedId]
    );

    const createdFloors = await getPropertyFloors(pool, societyId, insertedId);

    return res.status(201).json({
      success: true,
      message: "Property created successfully",
      data: {
        ...createdRows[0],
        floors: createdFloors,
      },
    });
  } catch (error) {
    console.error("Create society property error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const updateSocietyProperty = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const propertyId = parsePositiveInt(req.params.id);
    if (!propertyId) {
      return res.status(400).json({
        success: false,
        message: "Invalid property ID",
      });
    }

    const { societyId, isSuperAdmin } = ctx;
    const [existingRows] = isSuperAdmin
      ? await pool.query("SELECT * FROM properties WHERE id = ? LIMIT 1", [
          propertyId,
        ])
      : await pool.query(
          "SELECT * FROM properties WHERE id = ? AND society_id = ? LIMIT 1",
          [propertyId, societyId]
        );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Property not found",
      });
    }

    const existing = existingRows[0];
    const targetSocietyId =
      isSuperAdmin && societyId ? societyId : existing.society_id;

    const nextStructureId =
      req.body.structure_id !== undefined
        ? req.body.structure_id
        : existing.structure_id;
    const nextPropertyNumber =
      req.body.property_number !== undefined
        ? req.body.property_number.trim()
        : existing.property_number;
    const nextPropertyType =
      req.body.property_type !== undefined
        ? req.body.property_type
        : existing.property_type;
    const nextBhkTypeRaw =
      req.body.bhk_type !== undefined
        ? req.body.bhk_type
          ? req.body.bhk_type.trim()
          : null
        : existing.bhk_type;
    const nextBhkType = ["flat", "row_house", "bungalow"].includes(
      nextPropertyType
    )
      ? nextBhkTypeRaw
      : null;
    const nextArea =
      req.body.area !== undefined ? req.body.area : existing.area;
    const nextAreaUnit =
      req.body.area_unit !== undefined
        ? req.body.area_unit
        : existing.area_unit;
    const nextStatus =
      req.body.property_status !== undefined
        ? req.body.property_status
        : existing.property_status;
    const nextNotes =
      req.body.notes !== undefined
        ? req.body.notes
          ? req.body.notes.trim()
          : null
        : existing.notes;

    const isIndividualFloorType = ["row_house", "bungalow"].includes(
      nextPropertyType
    );
    const finalStructureId = nextStructureId;

    if (finalStructureId !== null && finalStructureId !== undefined) {
      const [structureRows] = await pool.query(
        "SELECT id, status FROM society_structures WHERE id = ? AND society_id = ? LIMIT 1",
        [finalStructureId, targetSocietyId]
      );
      if (structureRows.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Structure not found in the selected society",
        });
      }
      if (structureRows[0].status !== "active") {
        return res.status(400).json({
          success: false,
          message: "Selected structure is inactive",
        });
      }
    }

    const [dupRows] = await pool.query(
      "SELECT id FROM properties WHERE society_id = ? AND LOWER(property_number) = LOWER(?) AND id != ? LIMIT 1",
      [targetSocietyId, nextPropertyNumber, propertyId]
    );
    if (dupRows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Property number already exists in this society",
      });
    }

    let holdReasonSql = "hold_reason = ?";
    let holdAtSql = "";
    const isHold = nextStatus === "on_hold";
    const finalHoldReason = isHold
      ? (req.body.hold_reason !== undefined
          ? req.body.hold_reason?.trim()
          : existing.hold_reason) || null
      : null;

    if (isHold && existing.property_status !== "on_hold") {
      holdAtSql = ", hold_at = NOW()";
    } else if (!isHold) {
      holdAtSql = ", hold_at = NULL";
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      await conn.query(
        `UPDATE properties
         SET society_id = ?, structure_id = ?, property_number = ?, property_type = ?,
             bhk_type = ?, area = ?, area_unit = ?,
             property_status = ?, ${holdReasonSql} ${holdAtSql}, notes = ?, updated_by = ?
         WHERE id = ?`,
        [
          targetSocietyId,
          finalStructureId,
          nextPropertyNumber,
          nextPropertyType,
          nextBhkType,
          nextArea,
          nextAreaUnit,
          nextStatus,
          finalHoldReason,
          nextNotes,
          req.user?.userId ?? req.user?.id ?? null,
          propertyId,
        ]
      );

      if (isIndividualFloorType && req.body.floors !== undefined) {
        await syncPropertyFloors(
          conn,
          targetSocietyId,
          propertyId,
          Array.isArray(req.body.floors) ? req.body.floors : []
        );
      } else if (!isIndividualFloorType) {
        await conn.query(
          "DELETE FROM property_floors WHERE society_id = ? AND property_id = ?",
          [targetSocietyId, propertyId]
        );
      }

      await conn.commit();
    } catch (txError) {
      await conn.rollback();
      if (txError.statusCode) {
        return res.status(txError.statusCode).json({
          success: false,
          message: txError.message,
        });
      }
      throw txError;
    } finally {
      conn.release();
    }

    const [updatedRows] = await pool.query(
      `SELECT p.*, soc.name AS society_name, soc.society_code, soc.theme_color AS society_theme_color,
              st.name AS structure_name, st.structure_type
       FROM properties p
       LEFT JOIN societies soc ON p.society_id = soc.id
       LEFT JOIN society_structures st ON p.structure_id = st.id
       WHERE p.id = ?
       LIMIT 1`,
      [propertyId]
    );

    const updatedFloors = await getPropertyFloors(
      pool,
      targetSocietyId,
      propertyId
    );

    return res.json({
      success: true,
      message: "Property updated successfully",
      data: {
        ...updatedRows[0],
        floors: updatedFloors,
      },
    });
  } catch (error) {
    console.error("Update society property error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const updateSocietyPropertyStatus = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const propertyId = parsePositiveInt(req.params.id);
    if (!propertyId) {
      return res.status(400).json({
        success: false,
        message: "Invalid property ID",
      });
    }

    const { societyId, isSuperAdmin } = ctx;
    const [existingRows] =
      isSuperAdmin && !societyId
        ? await pool.query("SELECT id FROM properties WHERE id = ? LIMIT 1", [
            propertyId,
          ])
        : await pool.query(
            "SELECT id FROM properties WHERE id = ? AND society_id = ? LIMIT 1",
            [propertyId, societyId]
          );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Property not found",
      });
    }

    const { property_status, hold_reason = null } = req.body;
    const isHold = property_status === "on_hold";

    await pool.query(
      `UPDATE properties
       SET property_status = ?,
           hold_reason = ?,
           hold_at = ${isHold ? "NOW()" : "NULL"},
           status_updated_at = CURRENT_TIMESTAMP,
           status_updated_by = ?
       WHERE id = ?`,
      [property_status, isHold ? hold_reason?.trim() || null : null, req.user?.userId ?? req.user?.id ?? null, propertyId]
    );

    const [updatedRows] = await pool.query(
      `SELECT p.*, soc.name AS society_name, soc.society_code, soc.theme_color AS society_theme_color,
              st.name AS structure_name, st.structure_type
       FROM properties p
       LEFT JOIN societies soc ON p.society_id = soc.id
       LEFT JOIN society_structures st ON p.structure_id = st.id
       WHERE p.id = ?
       LIMIT 1`,
      [propertyId]
    );

    await recordStatusHistory(pool, {
      societyId,
      entityType: "property",
      entityId: propertyId,
      oldStatus: existingRows[0]?.property_status || null,
      newStatus: property_status,
      reason: isHold ? hold_reason?.trim() || null : req.body.reason || null,
      effectiveDate: req.body.effective_date || null,
      changedBy: req.user?.userId ?? req.user?.id ?? null,
    });

    return res.json({
      success: true,
      message: "Property status updated successfully",
      data: updatedRows[0],
    });
  } catch (error) {
    console.error("Update society property status error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const deleteSocietyProperty = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const propertyId = parsePositiveInt(req.params.id);
    if (!propertyId) {
      return res.status(400).json({
        success: false,
        message: "Invalid property ID",
      });
    }

    const { societyId, isSuperAdmin } = ctx;
    const [existingRows] =
      isSuperAdmin && !societyId
        ? await pool.query("SELECT id FROM properties WHERE id = ? LIMIT 1", [
            propertyId,
          ])
        : await pool.query(
            "SELECT id FROM properties WHERE id = ? AND society_id = ? LIMIT 1",
            [propertyId, societyId]
          );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Property not found",
      });
    }

    const permanent = req.query.permanent === "true" || req.body?.permanent === true;
    if (permanent) {
      const [permRows] = await pool.query(
        `SELECT 1 FROM role_permissions rp
         JOIN permissions p ON rp.permissionId = p.id
         JOIN users u ON u.role_id = rp.roleId
         WHERE u.id = ? AND p.permissionName = 'society_property.permanent_delete' LIMIT 1`,
        [req.user?.userId ?? req.user?.id]
      );
      if (permRows.length === 0) {
        return res.status(403).json({
          success: false,
          message: "Forbidden: missing society_property.permanent_delete permission",
        });
      }
    }
    const deletedBy = req.user?.userId ?? req.user?.id ?? null;

    if (permanent) {
      await pool.query("DELETE FROM properties WHERE id = ?", [propertyId]);
    } else {
      await pool.query(
        "UPDATE properties SET property_status = 'inactive', is_deleted = TRUE, deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ?",
        [deletedBy, propertyId]
      );
    }

    await logAudit(pool, {
      societyId,
      entityType: "property",
      entityId: propertyId,
      action: permanent ? "permanent_delete" : "soft_delete",
      changedBy: deletedBy,
    });

    return res.json({
      success: true,
      message: permanent
        ? "Property deleted permanently"
        : "Property deactivated and marked as deleted",
    });
  } catch (error) {
    console.error("Delete society property error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const restoreSocietyProperty = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({ success: false, message: ctx.error.message });
    }
    const propertyId = parsePositiveInt(req.params.id);
    if (!propertyId) {
      return res.status(400).json({ success: false, message: "Invalid property ID" });
    }
    const { societyId, isSuperAdmin } = ctx;
    const [result] =
      isSuperAdmin && !societyId
        ? await pool.query(
            "UPDATE properties SET property_status = 'active', is_deleted = FALSE, deleted_at = NULL, deleted_by = NULL WHERE id = ? AND deleted_at IS NOT NULL",
            [propertyId]
          )
        : await pool.query(
            "UPDATE properties SET property_status = 'active', is_deleted = FALSE, deleted_at = NULL, deleted_by = NULL WHERE id = ? AND society_id = ? AND deleted_at IS NOT NULL",
            [propertyId, societyId]
          );
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: "Deleted property not found" });
    }
    await logAudit(pool, {
      societyId,
      entityType: "property",
      entityId: propertyId,
      action: "restore",
      newStatus: "active",
      changedBy: req.user?.userId ?? req.user?.id ?? null,
    });

    return res.json({ success: true, message: "Property restored successfully" });
  } catch (error) {
    console.error("Restore society property error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const getSocietyPropertyOptions = async (req, res) => {
  try {
    const societyId = parsePositiveInt(req.query.society_id);
    const structureId = parsePositiveInt(req.query.structure_id);
    const search = String(req.query.search || req.query.q || "").trim();
    const conditions = ["p.deleted_at IS NULL"];
    const params = [];

    if (societyId) {
      conditions.push("p.society_id = ?");
      params.push(societyId);
    }
    if (structureId) {
      conditions.push("p.structure_id = ?");
      params.push(structureId);
    }
    if (search) {
      conditions.push("(p.property_number LIKE ? OR st.name LIKE ?)");
      params.push(`%${search}%`, `%${search}%`);
    }

    const [rows] = await pool.query(
      `SELECT p.id, p.society_id, p.structure_id, st.name AS structure_name,
              p.property_number, p.property_type, p.bhk_type, p.property_status
       FROM properties p
       LEFT JOIN society_structures st ON p.structure_id = st.id
       WHERE ${conditions.join(" AND ")}
       ORDER BY p.property_number ASC`,
      params
    );

    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Get society property options error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

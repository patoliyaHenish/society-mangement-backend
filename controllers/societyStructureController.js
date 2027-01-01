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
  const requestedSocietyId = parsePositiveInt(
    req.body?.society_id ?? req.query?.society_id
  );
  const targetSocietyId =
    user.roleName === "super_admin" && requestedSocietyId
      ? requestedSocietyId
      : user.society_id;

  if (!targetSocietyId) {
    if (user.roleName === "super_admin") {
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

  return {
    societyId: societyRows[0].id,
    isSuperAdmin: user.roleName === "super_admin",
  };
};

const buildStructureTree = (rows) => {
  const map = new Map();
  const roots = [];

  for (const row of rows) {
    map.set(row.id, { ...row, children: [] });
  }

  for (const row of rows) {
    const node = map.get(row.id);
    if (row.parent_id && map.has(row.parent_id)) {
      map.get(row.parent_id).children.push(node);
    } else {
      roots.push(node);
    }
  }

  return roots;
};

const wouldCreateCycle = async (societyId, structureId, newParentId) => {
  let currentParentId = newParentId;
  const visited = new Set([structureId]);

  while (currentParentId !== null && currentParentId !== undefined) {
    if (visited.has(currentParentId)) {
      return true;
    }
    visited.add(currentParentId);

    const [rows] = await pool.query(
      "SELECT parent_id FROM society_structures WHERE id = ? AND society_id = ? LIMIT 1",
      [currentParentId, societyId]
    );

    if (rows.length === 0) {
      break;
    }
    currentParentId = rows[0].parent_id;
  }

  return false;
};

const checkDuplicateName = async ({
  societyId,
  parentId,
  structureType,
  name,
  excludeId = null,
}) => {
  const conditions = [
    "society_id = ?",
    "structure_type = ?",
    "LOWER(name) = LOWER(?)",
  ];
  const params = [societyId, structureType, name.trim()];

  if (parentId === null || parentId === undefined) {
    conditions.push("parent_id IS NULL");
  } else {
    conditions.push("parent_id = ?");
    params.push(parentId);
  }

  if (excludeId !== null) {
    conditions.push("id != ?");
    params.push(excludeId);
  }

  const [rows] = await pool.query(
    `SELECT id FROM society_structures WHERE ${conditions.join(" AND ")} LIMIT 1`,
    params
  );

  return rows.length > 0;
};

const checkDuplicateDisplayOrder = async ({
  societyId,
  structureType,
  displayOrder,
  excludeId = null,
  queryRunner = pool,
}) => {
  const conditions = [
    "society_id = ?",
    "structure_type = ?",
    "display_order = ?",
  ];
  const params = [societyId, structureType, displayOrder];

  if (excludeId !== null) {
    conditions.push("id != ?");
    params.push(excludeId);
  }

  const [rows] = await queryRunner.query(
    `SELECT id FROM society_structures WHERE ${conditions.join(" AND ")} LIMIT 1`,
    params
  );

  return rows.length > 0;
};

export const getStructureOptions = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const conditions = [];
    const params = [];

    if (ctx.societyId) {
      conditions.push("society_id = ?");
      params.push(ctx.societyId);
    }

    if (req.query.status && String(req.query.status).trim()) {
      conditions.push("status = ?");
      params.push(String(req.query.status).trim());
    }

    if ((req.query.search || req.query.q) && String(req.query.search || req.query.q).trim()) {
      conditions.push("name LIKE ?");
      params.push(`%${String(req.query.search || req.query.q).trim()}%`);
    }

    if (req.query.status_updated_at && String(req.query.status_updated_at).trim()) {
      conditions.push("DATE(s.status_updated_at) = ?");
      params.push(String(req.query.status_updated_at).trim());
    }
    if (req.query.status_updated_by && String(req.query.status_updated_by).trim()) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users su WHERE su.id = s.status_updated_by AND su.name LIKE ?)"
      );
      params.push(`%${String(req.query.status_updated_by).trim()}%`);
    }
    if (req.query.created_by && String(req.query.created_by).trim()) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users cu WHERE cu.id = s.created_by AND cu.name LIKE ?)"
      );
      params.push(`%${String(req.query.created_by).trim()}%`);
    }
    if (req.query.updated_by && String(req.query.updated_by).trim()) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users uu WHERE uu.id = s.updated_by AND uu.name LIKE ?)"
      );
      params.push(`%${String(req.query.updated_by).trim()}%`);
    }
    const whereClause = conditions.length > 0 ? conditions.join(" AND ") : "1=1";

    const [rows] = await pool.query(
      `SELECT id, society_id, parent_id, name, structure_type, status
       FROM society_structures
       WHERE ${whereClause}
       ORDER BY display_order ASC, id ASC`,
      params
    );

    const rowMap = new Map(rows.map((r) => [r.id, r]));
    const buildHierarchyLabel = (row) => {
      const parts = [row.name];
      let currentParentId = row.parent_id;
      const visited = new Set([row.id]);
      while (currentParentId && rowMap.has(currentParentId) && !visited.has(currentParentId)) {
        visited.add(currentParentId);
        const parent = rowMap.get(currentParentId);
        parts.unshift(parent.name);
        currentParentId = parent.parent_id;
      }
      return parts.join(" → ");
    };

    const data = rows.map((row) => ({
      ...row,
      hierarchy_label: buildHierarchyLabel(row),
    }));

    return res.json({
      success: true,
      data,
    });
  } catch (error) {
    console.error("Get structure options error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const getSocietyOptions = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, name, society_code
       FROM societies
       WHERE deleted_at IS NULL
       ORDER BY name ASC`
    );

    return res.json({
      success: true,
      data: rows,
    });
  } catch (error) {
    console.error("Get society options error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const getSocietyStructures = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    const isFlat = String(req.query.flat).toLowerCase() === "true";
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, parseInt(req.query.limit, 10) || 50);
    const offset = (page - 1) * limit;

    const showDeleted = req.query.show_deleted === "true";
    const conditions = [
      showDeleted ? "s.deleted_at IS NOT NULL" : "s.deleted_at IS NULL",
    ];
    const params = [];

    if (req.query.deleted_at && String(req.query.deleted_at).trim()) {
      conditions.push("DATE(s.deleted_at) = ?");
      params.push(String(req.query.deleted_at).trim());
    }
    if (req.query.deleted_by && String(req.query.deleted_by).trim()) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users du WHERE du.id = s.deleted_by AND du.name LIKE ?)"
      );
      params.push(`%${String(req.query.deleted_by).trim()}%`);
    }

    if (societyId) {
      conditions.push("s.society_id = ?");
      params.push(societyId);
    }

    if (req.query.search && String(req.query.search).trim()) {
      conditions.push("s.name LIKE ?");
      params.push(`%${String(req.query.search).trim()}%`);
    }

    if (req.query.structure_type && String(req.query.structure_type).trim()) {
      conditions.push("s.structure_type = ?");
      params.push(String(req.query.structure_type).trim());
    }

    if (req.query.status && String(req.query.status).trim()) {
      conditions.push("s.status = ?");
      params.push(String(req.query.status).trim());
    }

    if (req.query.parent_id !== undefined && req.query.parent_id !== "") {
      if (String(req.query.parent_id).toLowerCase() === "null") {
        conditions.push("s.parent_id IS NULL");
      } else {
        const parentId = parsePositiveInt(req.query.parent_id);
        if (!parentId) {
          return res.status(400).json({
            success: false,
            message: "Invalid parent_id filter",
          });
        }
        conditions.push("s.parent_id = ?");
        params.push(parentId);
      }
    }

    if (
      req.query.display_order !== undefined &&
      String(req.query.display_order).trim() !== ""
    ) {
      const displayOrder = Number(req.query.display_order);
      if (Number.isInteger(displayOrder) && displayOrder >= 0) {
        conditions.push("s.display_order = ?");
        params.push(displayOrder);
      }
    }

    if (req.query.created_at && String(req.query.created_at).trim()) {
      conditions.push("DATE(s.created_at) = ?");
      params.push(String(req.query.created_at).trim());
    }

    if (req.query.updated_at && String(req.query.updated_at).trim()) {
      conditions.push("DATE(s.updated_at) = ?");
      params.push(String(req.query.updated_at).trim());
    }

    if (req.query.status_updated_at && String(req.query.status_updated_at).trim()) {
      conditions.push("DATE(s.status_updated_at) = ?");
      params.push(String(req.query.status_updated_at).trim());
    }
    if (req.query.status_updated_by && String(req.query.status_updated_by).trim()) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users su WHERE su.id = s.status_updated_by AND su.name LIKE ?)"
      );
      params.push(`%${String(req.query.status_updated_by).trim()}%`);
    }
    if (req.query.created_by && String(req.query.created_by).trim()) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users cu WHERE cu.id = s.created_by AND cu.name LIKE ?)"
      );
      params.push(`%${String(req.query.created_by).trim()}%`);
    }
    if (req.query.updated_by && String(req.query.updated_by).trim()) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users uu WHERE uu.id = s.updated_by AND uu.name LIKE ?)"
      );
      params.push(`%${String(req.query.updated_by).trim()}%`);
    }
    const whereClause = conditions.length > 0 ? conditions.join(" AND ") : "1=1";

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM society_structures s
       LEFT JOIN societies soc ON s.society_id = soc.id
       WHERE ${whereClause}`,
      params
    );
    const total = countRows[0]?.total || 0;

    if (isFlat) {
      const [rows] = await pool.query(
        `SELECT s.id, s.society_id, soc.name AS society_name, soc.society_code AS society_code, soc.theme_color AS society_theme_color, s.parent_id, p.name AS parent_name, s.name, s.structure_type, s.display_order, s.status, s.status_updated_at, s.status_updated_by, su.name AS status_updated_by_name, s.created_by, cu.name AS created_by_name, s.updated_by, uu.name AS updated_by_name, s.created_at, s.updated_at, s.deleted_at, s.deleted_by, du.name AS deleted_by_name
         FROM society_structures s
         LEFT JOIN societies soc ON s.society_id = soc.id
         LEFT JOIN society_structures p ON s.parent_id = p.id
         LEFT JOIN users du ON s.deleted_by = du.id
         LEFT JOIN users su ON s.status_updated_by = su.id
         LEFT JOIN users cu ON s.created_by = cu.id
         LEFT JOIN users uu ON s.updated_by = uu.id
         WHERE ${whereClause}
         ORDER BY s.display_order ASC, s.id ASC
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
    }

    const [rows] = await pool.query(
      `SELECT s.id, s.society_id, soc.name AS society_name, soc.society_code AS society_code, soc.theme_color AS society_theme_color, s.parent_id, p.name AS parent_name, s.name, s.structure_type, s.display_order, s.status, s.status_updated_at, s.status_updated_by, su.name AS status_updated_by_name, s.created_by, cu.name AS created_by_name, s.updated_by, uu.name AS updated_by_name, s.created_at, s.updated_at, s.deleted_at, s.deleted_by, du.name AS deleted_by_name
       FROM society_structures s
       LEFT JOIN societies soc ON s.society_id = soc.id
       LEFT JOIN society_structures p ON s.parent_id = p.id
       LEFT JOIN users du ON s.deleted_by = du.id
       LEFT JOIN users su ON s.status_updated_by = su.id
       LEFT JOIN users cu ON s.created_by = cu.id
       LEFT JOIN users uu ON s.updated_by = uu.id
       WHERE ${whereClause}
       ORDER BY s.display_order ASC, s.id ASC`,
      params
    );

    return res.json({
      success: true,
      data: buildStructureTree(rows),
      pagination: {
        total,
        page: 1,
        limit: total || limit,
        totalPages: 1,
      },
    });
  } catch (error) {
    console.error("Get society structures error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const getSocietyStructureById = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const structureId = parsePositiveInt(req.params.id);
    if (!structureId) {
      return res.status(400).json({
        success: false,
        message: "Invalid structure ID",
      });
    }

    const [rows] = await pool.query(
      `SELECT s.id, s.society_id, soc.name AS society_name, s.parent_id, s.name, s.structure_type, s.display_order, s.status, s.status_updated_at, s.created_at, s.updated_at
       FROM society_structures s
       LEFT JOIN societies soc ON s.society_id = soc.id
       WHERE s.id = ? AND s.society_id = ?
       LIMIT 1`,
      [structureId, ctx.societyId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Society structure not found",
      });
    }

    const structure = rows[0];
    let parent = null;

    if (structure.parent_id) {
      const [parentRows] = await pool.query(
        `SELECT id, society_id, parent_id, name, structure_type, display_order, status
         FROM society_structures
         WHERE id = ? AND society_id = ?
         LIMIT 1`,
        [structure.parent_id, ctx.societyId]
      );
      parent = parentRows[0] || null;
    }

    const [children] = await pool.query(
      `SELECT id, society_id, parent_id, name, structure_type, display_order, status, created_at, updated_at
       FROM society_structures
       WHERE parent_id = ? AND society_id = ?
       ORDER BY display_order ASC, id ASC`,
      [structure.id, ctx.societyId]
    );

    return res.json({
      success: true,
      data: {
        ...structure,
        parent,
        children,
      },
    });
  } catch (error) {
    console.error("Get society structure by ID error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const createSocietyStructure = async (req, res) => {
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
      name,
      structure_type,
      parent_id = null,
      display_order = 0,
      status = "active",
    } = req.body;

    if (parent_id !== null && parent_id !== undefined) {
      const [parentRows] = await pool.query(
        "SELECT id FROM society_structures WHERE id = ? AND society_id = ? LIMIT 1",
        [parent_id, societyId]
      );
      if (parentRows.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Parent structure not found in your society",
        });
      }
    }

    const isDuplicate = await checkDuplicateName({
      societyId,
      parentId: parent_id,
      structureType: structure_type,
      name,
    });

    if (isDuplicate) {
      return res.status(409).json({
        success: false,
        message:
          "A structure with the same name and type already exists under this parent",
      });
    }

    const isDuplicateOrder = await checkDuplicateDisplayOrder({
      societyId,
      structureType: structure_type,
      displayOrder: display_order,
    });

    if (isDuplicateOrder) {
      return res.status(409).json({
        success: false,
        message:
          "Display order already exists for this society and structure type",
      });
    }

    const [result] = await pool.query(
      `INSERT INTO society_structures
       (society_id, parent_id, name, structure_type, display_order, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        societyId,
        parent_id,
        name.trim(),
        structure_type,
        display_order,
        status,
        req.user?.userId ?? req.user?.id ?? null,
      ]
    );

    const [createdRows] = await pool.query(
      `SELECT id, society_id, parent_id, name, structure_type, display_order, status, created_at, updated_at
       FROM society_structures
       WHERE id = ? AND society_id = ?
       LIMIT 1`,
      [result.insertId, societyId]
    );

    return res.status(201).json({
      success: true,
      message: "Society structure created successfully",
      data: createdRows[0],
    });
  } catch (error) {
    console.error("Create society structure error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const updateSocietyStructure = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const structureId = parsePositiveInt(req.params.id);
    if (!structureId) {
      return res.status(400).json({
        success: false,
        message: "Invalid structure ID",
      });
    }

    const { societyId, isSuperAdmin } = ctx;
    const [existingRows] = isSuperAdmin
      ? await pool.query(
          `SELECT id, society_id, parent_id, name, structure_type, display_order, status
           FROM society_structures
           WHERE id = ?
           LIMIT 1`,
          [structureId]
        )
      : await pool.query(
          `SELECT id, society_id, parent_id, name, structure_type, display_order, status
           FROM society_structures
           WHERE id = ? AND society_id = ?
           LIMIT 1`,
          [structureId, societyId]
        );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Society structure not found",
      });
    }

    const existing = existingRows[0];
    const targetSocietyId =
      isSuperAdmin && societyId ? societyId : existing.society_id;
    const nextName =
      req.body.name !== undefined ? req.body.name.trim() : existing.name;
    const nextType =
      req.body.structure_type !== undefined
        ? req.body.structure_type
        : existing.structure_type;
    const nextParentId =
      req.body.parent_id !== undefined
        ? req.body.parent_id
        : existing.parent_id;
    const nextDisplayOrder =
      req.body.display_order !== undefined
        ? req.body.display_order
        : existing.display_order;
    const nextStatus =
      req.body.status !== undefined ? req.body.status : existing.status;

    if (nextParentId !== null && nextParentId !== undefined) {
      if (nextParentId === structureId) {
        return res.status(400).json({
          success: false,
          message: "A structure cannot be its own parent",
        });
      }

      const [parentRows] = await pool.query(
        "SELECT id, society_id FROM society_structures WHERE id = ? LIMIT 1",
        [nextParentId]
      );
      if (parentRows.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Parent structure not found",
        });
      }

      const parentSocietyId = parentRows[0].society_id;
      if (!isSuperAdmin && parentSocietyId !== societyId) {
        return res.status(400).json({
          success: false,
          message: "Parent structure not found in your society",
        });
      }

      const hasCycle = await wouldCreateCycle(
        parentSocietyId,
        structureId,
        nextParentId
      );
      if (hasCycle) {
        return res.status(400).json({
          success: false,
          message: "A structure cannot be moved under one of its descendants",
        });
      }
    }

    const effectiveSocietyId =
      nextParentId !== null && nextParentId !== undefined
        ? (
            await pool.query(
              "SELECT society_id FROM society_structures WHERE id = ? LIMIT 1",
              [nextParentId]
            )
          )[0][0].society_id
        : targetSocietyId;

    const isDuplicate = await checkDuplicateName({
      societyId: effectiveSocietyId,
      parentId: nextParentId,
      structureType: nextType,
      name: nextName,
      excludeId: structureId,
    });

    if (isDuplicate) {
      return res.status(409).json({
        success: false,
        message:
          "A structure with the same name and type already exists under this parent",
      });
    }

    const isDuplicateOrder = await checkDuplicateDisplayOrder({
      societyId: effectiveSocietyId,
      structureType: nextType,
      displayOrder: nextDisplayOrder,
      excludeId: structureId,
    });

    if (isDuplicateOrder) {
      return res.status(409).json({
        success: false,
        message:
          "Display order already exists for this society and structure type",
      });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      await connection.query(
        `UPDATE society_structures
         SET society_id = ?, name = ?, structure_type = ?, parent_id = ?, display_order = ?, status = ?, status_updated_at = ${nextStatus !== existing.status ? "CURRENT_TIMESTAMP" : "status_updated_at"}, status_updated_by = ${nextStatus !== existing.status ? "?" : "status_updated_by"}, updated_by = ?
         WHERE id = ?`,
        [
          effectiveSocietyId,
          nextName,
          nextType,
          nextParentId,
          nextDisplayOrder,
          nextStatus,
          ...(nextStatus !== existing.status ? [req.user?.userId ?? req.user?.id ?? null] : []),
          req.user?.userId ?? req.user?.id ?? null,
          structureId,
        ]
      );

      if (effectiveSocietyId !== existing.society_id) {
        const descendantIds = [];
        let queue = [structureId];
        while (queue.length > 0) {
          const placeholders = queue.map(() => "?").join(", ");
          const [childRows] = await connection.query(
            `SELECT id FROM society_structures WHERE parent_id IN (${placeholders})`,
            queue
          );
          const nextQueue = childRows.map((r) => r.id);
          descendantIds.push(...nextQueue);
          queue = nextQueue;
        }

        if (descendantIds.length > 0) {
          const descPlaceholders = descendantIds.map(() => "?").join(", ");
          await connection.query(
            `UPDATE society_structures SET society_id = ? WHERE id IN (${descPlaceholders})`,
            [effectiveSocietyId, ...descPlaceholders ? descendantIds : []]
          );
        }
      }

      await connection.commit();
    } catch (txErr) {
      await connection.rollback();
      throw txErr;
    } finally {
      connection.release();
    }

    const [updatedRows] = await pool.query(
      `SELECT id, society_id, parent_id, name, structure_type, display_order, status, created_at, updated_at
       FROM society_structures
       WHERE id = ?
       LIMIT 1`,
      [structureId]
    );

    return res.json({
      success: true,
      message: "Society structure updated successfully",
      data: updatedRows[0],
    });
  } catch (error) {
    console.error("Update society structure error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const updateSocietyStructureStatus = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const structureId = parsePositiveInt(req.params.id);
    if (!structureId) {
      return res.status(400).json({
        success: false,
        message: "Invalid structure ID",
      });
    }

    const { societyId } = ctx;
    const { status } = req.body;

    const [existingRows] = await pool.query(
      "SELECT id FROM society_structures WHERE id = ? AND society_id = ? LIMIT 1",
      [structureId, societyId]
    );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Society structure not found",
      });
    }

    await pool.query(
      "UPDATE society_structures SET status = ?, status_updated_at = CURRENT_TIMESTAMP, status_updated_by = ? WHERE id = ? AND society_id = ?",
      [status, structureId, societyId]
    );

    if (status === "inactive") {
      await pool.query(
        "UPDATE properties SET property_status = 'inactive' WHERE society_id = ? AND structure_id = ?",
        [societyId, structureId]
      );
    }

    const [updatedRows] = await pool.query(
      `SELECT id, society_id, parent_id, name, structure_type, display_order, status, created_at, updated_at
       FROM society_structures
       WHERE id = ? AND society_id = ?
       LIMIT 1`,
      [structureId, societyId]
    );

    await recordStatusHistory(pool, {
      societyId,
      entityType: "society_structure",
      entityId: structureId,
      oldStatus: existingRows[0]?.status || null,
      newStatus: status,
      reason: req.body.reason || null,
      effectiveDate: req.body.effective_date || null,
      changedBy: req.user?.userId ?? req.user?.id ?? null,
    });

    return res.json({
      success: true,
      message: "Society structure status updated successfully",
      data: updatedRows[0],
    });
  } catch (error) {
    console.error("Update society structure status error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const reorderSocietyStructures = async (req, res) => {
  let connection;
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId, isSuperAdmin } = ctx;
    const { structures } = req.body;
    const ids = [...new Set(structures.map((item) => item.id))];

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const placeholders = ids.map(() => "?").join(", ");
    const [existingRows] =
      isSuperAdmin && !societyId
        ? await connection.query(
            `SELECT id, society_id, structure_type FROM society_structures WHERE id IN (${placeholders})`,
            ids
          )
        : await connection.query(
            `SELECT id, society_id, structure_type FROM society_structures WHERE society_id = ? AND id IN (${placeholders})`,
            [societyId, ...ids]
          );

    if (existingRows.length !== ids.length) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "One or more structures were not found in your society",
      });
    }

    const rowMap = new Map(existingRows.map((r) => [r.id, r]));

    for (const item of structures) {
      const targetRow = rowMap.get(item.id);
      const isDuplicateOrder = await checkDuplicateDisplayOrder({
        societyId: targetRow.society_id,
        structureType: targetRow.structure_type,
        displayOrder: item.display_order,
        excludeId: item.id,
        queryRunner: connection,
      });

      if (isDuplicateOrder) {
        await connection.rollback();
        return res.status(409).json({
          success: false,
          message:
            "Display order already exists for this society and structure type",
        });
      }

      if (isSuperAdmin && !societyId) {
        await connection.query(
          "UPDATE society_structures SET display_order = ? WHERE id = ?",
          [item.display_order, item.id]
        );
      } else {
        await connection.query(
          "UPDATE society_structures SET display_order = ? WHERE id = ? AND society_id = ?",
          [item.display_order, item.id, societyId]
        );
      }
    }

    await connection.commit();

    return res.json({
      success: true,
      message: "Society structures reordered successfully",
    });
  } catch (error) {
    if (connection) {
      await connection.rollback();
    }
    console.error("Reorder society structures error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

export const deleteSocietyStructure = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const structureId = parsePositiveInt(req.params.id);
    if (!structureId) {
      return res.status(400).json({
        success: false,
        message: "Invalid structure ID",
      });
    }

    const { societyId, isSuperAdmin } = ctx;
    const [existingRows] =
      isSuperAdmin && !societyId
        ? await pool.query(
            "SELECT id FROM society_structures WHERE id = ? LIMIT 1",
            [structureId]
          )
        : await pool.query(
            "SELECT id FROM society_structures WHERE id = ? AND society_id = ? LIMIT 1",
            [structureId, societyId]
          );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Society structure not found",
      });
    }

    const [childRows] = await pool.query(
      "SELECT id FROM society_structures WHERE parent_id = ? LIMIT 1",
      [structureId]
    );
    if (childRows.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Cannot delete structure that has child structures",
      });
    }

    const [propertyRows] = await pool.query(
      "SELECT id FROM properties WHERE structure_id = ? LIMIT 1",
      [structureId]
    );
    if (propertyRows.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Cannot delete structure because properties exist for it",
      });
    }

    const permanent = req.query.permanent === "true" || req.body?.permanent === true;
    if (permanent) {
      const [permRows] = await pool.query(
        `SELECT 1 FROM role_permissions rp
         JOIN permissions p ON rp.permissionId = p.id
         JOIN users u ON u.role_id = rp.roleId
         WHERE u.id = ? AND p.permissionName = 'society_structure.permanent_delete' LIMIT 1`,
        [req.user?.userId ?? req.user?.id]
      );
      if (permRows.length === 0) {
        return res.status(403).json({
          success: false,
          message: "Forbidden: missing society_structure.permanent_delete permission",
        });
      }
    }
    const deletedBy = req.user?.userId ?? req.user?.id ?? null;

    if (permanent) {
      await pool.query("DELETE FROM society_structures WHERE id = ?", [
        structureId,
      ]);
    } else {
      await pool.query(
        "UPDATE society_structures SET status = 'inactive', is_deleted = TRUE, deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ?",
        [deletedBy, structureId]
      );
    }

    await logAudit(pool, {
      societyId,
      entityType: "society_structure",
      entityId: structureId,
      action: permanent ? "permanent_delete" : "soft_delete",
      changedBy: deletedBy,
    });

    return res.json({
      success: true,
      message: permanent
        ? "Society structure deleted permanently"
        : "Society structure deactivated and marked as deleted",
    });
  } catch (error) {
    console.error("Delete society structure error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const restoreSocietyStructure = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({ success: false, message: ctx.error.message });
    }
    const structureId = parsePositiveInt(req.params.id);
    if (!structureId) {
      return res.status(400).json({ success: false, message: "Invalid structure ID" });
    }
    const { societyId, isSuperAdmin } = ctx;
    const [result] =
      isSuperAdmin && !societyId
        ? await pool.query(
            "UPDATE society_structures SET status = 'active', is_deleted = FALSE, deleted_at = NULL, deleted_by = NULL WHERE id = ? AND deleted_at IS NOT NULL",
            [structureId]
          )
        : await pool.query(
            "UPDATE society_structures SET status = 'active', is_deleted = FALSE, deleted_at = NULL, deleted_by = NULL WHERE id = ? AND society_id = ? AND deleted_at IS NOT NULL",
            [structureId, societyId]
          );
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: "Deleted society structure not found" });
    }
    await logAudit(pool, {
      societyId,
      entityType: "society_structure",
      entityId: structureId,
      action: "restore",
      newStatus: "active",
      changedBy: req.user?.userId ?? req.user?.id ?? null,
    });

    return res.json({ success: true, message: "Society structure restored successfully" });
  } catch (error) {
    console.error("Restore society structure error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

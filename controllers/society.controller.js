import { handleServerError } from "../utils/erroHandler.js";
import pool from "../config/db.js";
import { SOCIETY_STATUSES, recordStatusHistory, logAudit } from "../utils/statusHistory.js";

export const getSocietyOptions = async (req, res) => {
  try {
    const search = String(req.query.search || req.query.q || "").trim();
    const conditions = ["deleted_at IS NULL", "status = 'active'"];
    const params = [];
    if (search) {
      conditions.push("(name LIKE ? OR society_code LIKE ?)");
      params.push(`%${search}%`, `%${search}%`);
    }
    const [rows] = await pool.query(
      `SELECT id, name, society_code, status
       FROM societies
       WHERE ${conditions.join(" AND ")}
       ORDER BY name ASC
       LIMIT 50`,
      params
    );
    return res.json({
      success: true,
      data: rows,
    });
  } catch (error) {
    console.error("getSocietyOptions error:", error);
    return handleServerError(res, error, "Failed to fetch society options", 500, req);
  }
};

export const getSocieties = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, parseInt(req.query.limit, 10) || 10);
    const offset = (page - 1) * limit;

    const showDeleted = req.query.show_deleted === "true";
    const conditions = [
      showDeleted ? "s.deleted_at IS NOT NULL" : "s.deleted_at IS NULL",
    ];
    const params = [];

    const likeFields = [
      ["society_code", "s.society_code"],
      ["name", "s.name"],
      ["slug", "s.slug"],
      ["contact_person", "s.contact_person"],
      ["contact_mobile", "s.contact_mobile"],
      ["city", "s.city"],
      ["state", "s.state"],
      ["pincode", "s.pincode"],
      ["note", "s.note"],
      ["admin_name", "a.name"],
      ["admin_email", "a.email"],
      ["admin_mobile", "a.mobile"],
      ["created_by", "u.name"],
      ["updated_by", "uu.name"],
      ["status_updated_by", "su.name"],
      ["deleted_by", "du.name"],
    ];

    for (const [paramKey, col] of likeFields) {
      const val = req.query[paramKey];
      if (val && String(val).trim()) {
        conditions.push(`${col} LIKE ?`);
        params.push(`%${String(val).trim()}%`);
      }
    }

    const exactFields = [
      ["society_type", "s.society_type"],
      ["country", "s.country"],
      ["status", "s.status"],
      ["theme_color", "s.theme_color"],
      ["admin_status", "a.status"],
    ];

    for (const [paramKey, col] of exactFields) {
      const val = req.query[paramKey];
      if (val && String(val).trim()) {
        conditions.push(`${col} = ?`);
        params.push(String(val).trim());
      }
    }

    const dateFields = [
      ["status_updated_at", "s.status_updated_at"],
      ["created_at", "s.created_at"],
      ["updated_at", "s.updated_at"],
      ["deleted_at", "s.deleted_at"],
      ["admin_status_updated_at", "a.status_updated_at"],
      ["admin_created_at", "a.created_at"],
      ["admin_updated_at", "a.updated_at"],
    ];

    for (const [paramKey, col] of dateFields) {
      const val = req.query[paramKey];
      if (val && String(val).trim()) {
        conditions.push(`DATE(${col}) = ?`);
        params.push(String(val).trim());
      }
    }

    const whereClause = conditions.join(" AND ");

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM societies s
       LEFT JOIN users u ON s.created_by = u.id
       LEFT JOIN users uu ON s.updated_by = uu.id
       LEFT JOIN users du ON s.deleted_by = du.id
       LEFT JOIN users su ON s.status_updated_by = su.id
       LEFT JOIN roles ar ON ar.roleName = 'resident_owner'
       LEFT JOIN users a ON a.society_id = s.id AND a.role_id = ar.id AND a.deleted_at IS NULL
       WHERE ${whereClause}`,
      params
    );
    const total = countRows[0]?.total || 0;

    const [rows] = await pool.query(
      `SELECT s.*, u.name AS created_by_name, uu.name AS updated_by_name, du.name AS deleted_by_name, su.name AS status_updated_by_name,
              a.id AS admin_id, a.name AS admin_name, a.email AS admin_email,
              a.mobile AS admin_mobile, a.status AS admin_status,
              a.status_updated_at AS admin_status_updated_at,
              a.created_at AS admin_created_at, a.updated_at AS admin_updated_at
       FROM societies s
       LEFT JOIN users u ON s.created_by = u.id
       LEFT JOIN users uu ON s.updated_by = uu.id
       LEFT JOIN users du ON s.deleted_by = du.id
       LEFT JOIN users su ON s.status_updated_by = su.id
       LEFT JOIN roles ar ON ar.roleName = 'resident_owner'
       LEFT JOIN users a ON a.society_id = s.id AND a.role_id = ar.id AND a.deleted_at IS NULL
       WHERE ${whereClause}
       ORDER BY s.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return res.status(200).json({
      success: true,
      societies: rows,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    });
  } catch (error) {
    console.error("Get societies error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const getSocietyById = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT s.*, u.name AS created_by_name
       FROM societies s
       LEFT JOIN users u ON s.created_by = u.id
       WHERE s.id = ? AND s.deleted_at IS NULL
       LIMIT 1`,
      [req.params.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Society not found",
      });
    }

    return res.status(200).json({
      success: true,
      society: rows[0],
    });
  } catch (error) {
    console.error("Get society error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const createSociety = async (req, res) => {
  try {
    const {
      society_code,
      name,
      slug,
      society_type = "residential",
      note = null,
      contact_person = null,
      contact_email = null,
      contact_mobile = null,
      address,
      city,
      state,
      country = "India",
      pincode = null,
      status = "active",
      theme_color = "emerald",
    } = req.body;

    if (
      !society_code ||
      !name ||
      !slug ||
      !contact_person ||
      !contact_mobile ||
      !address ||
      !city ||
      !state
    ) {
      return res.status(400).json({
        success: false,
        message:
          "society_code, name, slug, contact_person, contact_mobile, address, city, and state are required",
      });
    }

    const [existingCode] = await pool.query(
      "SELECT id FROM societies WHERE society_code = ? AND deleted_at IS NULL LIMIT 1",
      [society_code.trim()]
    );
    if (existingCode.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Society code already exists",
      });
    }

    const [existingSlug] = await pool.query(
      "SELECT id FROM societies WHERE slug = ? AND deleted_at IS NULL LIMIT 1",
      [slug.trim()]
    );
    if (existingSlug.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Slug already exists",
      });
    }

    const createdBy = req.user.userId ?? req.user.id;

    const [result] = await pool.query(
      `INSERT INTO societies (
        society_code, name, slug, society_type, note,
        contact_person, contact_email, contact_mobile,
        address, city, state, country, pincode, status, theme_color, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        society_code,
        name,
        slug,
        society_type,
        note,
        contact_person,
        contact_email,
        contact_mobile,
        address,
        city,
        state,
        country,
        pincode,
        status,
        theme_color,
        createdBy,
      ]
    );

    const [rows] = await pool.query(
      "SELECT * FROM societies WHERE id = ? LIMIT 1",
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: "Society created successfully",
      society: rows[0],
    });
  } catch (error) {
    console.error("Create society error:", error);
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "Society code or slug already exists",
      });
    }
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const updateSociety = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      society_code,
      name,
      slug,
      society_type,
      note,
      contact_person,
      contact_email,
      contact_mobile,
      address,
      city,
      state,
      country,
      pincode,
      status,
      theme_color,
    } = req.body;

    const [existing] = await pool.query(
      "SELECT id, society_code, slug, status FROM societies WHERE id = ? AND deleted_at IS NULL LIMIT 1",
      [id]
    );
    if (existing.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Society not found",
      });
    }

    if (society_code && society_code.trim() !== existing[0].society_code) {
      const [existingCode] = await pool.query(
        "SELECT id FROM societies WHERE society_code = ? AND id != ? AND deleted_at IS NULL LIMIT 1",
        [society_code.trim(), Number(id)]
      );
      if (existingCode.length > 0) {
        return res.status(409).json({
          success: false,
          message: "Society code already exists",
        });
      }
    }

    if (slug && slug.trim() !== existing[0].slug) {
      const [existingCode] = await pool.query(
      "SELECT id FROM societies WHERE society_code = ? AND deleted_at IS NULL LIMIT 1",
      [society_code.trim()]
    );
    if (existingCode.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Society code already exists",
      });
    }

    const [existingSlug] = await pool.query(
        "SELECT id FROM societies WHERE slug = ? AND id != ? AND deleted_at IS NULL LIMIT 1",
        [slug.trim(), id]
      );
      if (existingSlug.length > 0) {
        return res.status(409).json({
          success: false,
          message: "Slug already exists",
        });
      }
    }

    const statusChanged = status && status !== existing[0].status;

    await pool.query(
      `UPDATE societies SET
        society_code = COALESCE(?, society_code),
        name = COALESCE(?, name),
        slug = COALESCE(?, slug),
        society_type = COALESCE(?, society_type),
        note = COALESCE(?, note),
        contact_person = COALESCE(?, contact_person),
        contact_email = COALESCE(?, contact_email),
        contact_mobile = COALESCE(?, contact_mobile),
        address = COALESCE(?, address),
        city = COALESCE(?, city),
        state = COALESCE(?, state),
        country = COALESCE(?, country),
        pincode = COALESCE(?, pincode),
        status = COALESCE(?, status),
        theme_color = COALESCE(?, theme_color),
        status_updated_at = ${statusChanged ? "CURRENT_TIMESTAMP" : "status_updated_at"},
        status_updated_by = ${statusChanged ? "?" : "status_updated_by"},
        updated_by = ?
      WHERE id = ? AND deleted_at IS NULL`,
      [
        society_code ?? null,
        name ?? null,
        slug ?? null,
        society_type ?? null,
        note ?? null,
        contact_person ?? null,
        contact_email ?? null,
        contact_mobile ?? null,
        address ?? null,
        city ?? null,
        state ?? null,
        country ?? null,
        pincode ?? null,
        status ?? null,
        theme_color ?? null,
        ...(statusChanged ? [req.user?.userId ?? req.user?.id ?? null] : []),
        req.user?.userId ?? req.user?.id ?? null,
        id,
      ]
    );

    if (status === "inactive") {
      await pool.query(
        "UPDATE society_structures SET status = 'inactive' WHERE society_id = ?",
        [id]
      );
      await pool.query(
        "UPDATE properties SET property_status = 'inactive' WHERE society_id = ?",
        [id]
      );
    }

    const [rows] = await pool.query(
      "SELECT * FROM societies WHERE id = ? LIMIT 1",
      [id]
    );

    if (statusChanged) {
      await recordStatusHistory(pool, {
        societyId: Number(id),
        entityType: "society",
        entityId: Number(id),
        oldStatus: existing.status,
        newStatus: status,
        reason: req.body.status_reason || null,
        effectiveDate: req.body.effective_date || null,
        changedBy: req.user?.userId ?? req.user?.id ?? null,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Society updated successfully",
      society: rows[0],
    });
  } catch (error) {
    console.error("Update society error:", error);
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "Society code or slug already exists",
      });
    }
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const deleteSociety = async (req, res) => {
  try {
    const { id } = req.params;
    const permanent = req.query.permanent === "true" || req.body?.permanent === true;
    if (permanent) {
      const [permRows] = await pool.query(
        `SELECT 1 FROM role_permissions rp
         JOIN permissions p ON rp.permissionId = p.id
         JOIN users u ON u.role_id = rp.roleId
         WHERE u.id = ? AND p.permissionName = 'societies.permanent_delete' LIMIT 1`,
        [req.user?.userId ?? req.user?.id]
      );
      if (permRows.length === 0) {
        return res.status(403).json({
          success: false,
          message: "Forbidden: missing societies.permanent_delete permission",
        });
      }
    }
    const deletedBy = req.user?.userId ?? req.user?.id ?? null;

    const [structureRows] = await pool.query(
      "SELECT id FROM society_structures WHERE society_id = ? LIMIT 1",
      [id]
    );

    if (structureRows.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Cannot delete society because society structures exist for it",
      });
    }

    const [result] = permanent
      ? await pool.query("DELETE FROM societies WHERE id = ?", [id])
      : await pool.query(
          "UPDATE societies SET status = 'inactive', is_deleted = TRUE, deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ? AND deleted_at IS NULL",
          [deletedBy, id]
        );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Society not found",
      });
    }

    await logAudit(pool, {
      societyId: Number(id),
      entityType: "society",
      entityId: Number(id),
      action: permanent ? "permanent_delete" : "soft_delete",
      changedBy: deletedBy,
    });

    return res.status(200).json({
      success: true,
      message: permanent
        ? "Society deleted permanently"
        : "Society deactivated and marked as deleted",
    });
  } catch (error) {
    console.error("Delete society error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const restoreSociety = async (req, res) => {
  try {
    const { id } = req.params;
    const [result] = await pool.query(
      "UPDATE societies SET status = 'active', is_deleted = FALSE, deleted_at = NULL, deleted_by = NULL WHERE id = ? AND deleted_at IS NOT NULL",
      [id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: "Deleted society not found" });
    }
    await logAudit(pool, {
      societyId: Number(id),
      entityType: "society",
      entityId: Number(id),
      action: "restore",
      newStatus: "active",
      changedBy: req.user?.userId ?? req.user?.id ?? null,
    });

    return res.status(200).json({ success: true, message: "Society restored successfully" });
  } catch (error) {
    console.error("Restore society error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

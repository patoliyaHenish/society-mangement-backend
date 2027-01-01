import { handleServerError } from "../utils/erroHandler.js";
import pool from "../config/db.js";
import { logAudit } from "../utils/statusHistory.js";
import { deleteFileFromS3, updateFileInS3, uploadFileToS3 } from "../utils/s3.js";
import {
  assignPropertyOwner,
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

  return { societyId: societyId || null, isSuperAdmin, userId };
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
    const ownerName = String(req.query.owner_name || "").trim();
    const residentCode = String(req.query.resident_code || "").trim();
    const mobile = String(req.query.mobile || "").trim();
    const structureId = parsePositiveInt(req.query.structure_id);
    const propertyId = parsePositiveInt(req.query.property_id);
    const floorId = parsePositiveInt(req.query.floor_id);
    const ownershipScope = String(req.query.ownership_scope || "").trim();
    const ownershipType = String(req.query.ownership_type || "").trim();
    const isCurrentlyResiding = String(req.query.is_currently_residing ?? "").trim().toLowerCase();
    const residingUpdatedAt = String(req.query.residing_updated_at || "").trim();
    const status = String(req.query.status || "").trim();
    const startDate = String(req.query.start_date || "").trim();
    const endDate = String(req.query.end_date || "").trim();
    const sharePct = String(req.query.ownership_percentage || "").trim();
    const documentNumber = String(req.query.document_number || "").trim();
    const registrationDate = String(req.query.registration_date || "").trim();
    const notes = String(req.query.notes || "").trim();
    const createdAt = String(req.query.created_at || "").trim();
    const updatedAt = String(req.query.updated_at || "").trim();
    const createdBy = String(req.query.created_by || "").trim();
    const updatedBy = String(req.query.updated_by || "").trim();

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
    if (floorId) {
      conditions.push("po.floor_id = ?");
      params.push(floorId);
    }
    if (ownershipScope === "whole_property") {
      conditions.push("po.floor_id IS NULL");
    } else if (ownershipScope === "floor") {
      conditions.push("po.floor_id IS NOT NULL");
    }
    if (ownershipType) {
      conditions.push("po.ownership_type = ?");
      params.push(ownershipType);
    }
    if (isCurrentlyResiding === "true" || isCurrentlyResiding === "1") {
      conditions.push("po.is_currently_residing = 1");
    } else if (isCurrentlyResiding === "false" || isCurrentlyResiding === "0") {
      conditions.push("po.is_currently_residing = 0");
    }
    if (residingUpdatedAt) {
      conditions.push("DATE(po.residing_updated_at) = ?");
      params.push(residingUpdatedAt);
    }
    if (status) {
      conditions.push("po.status = ?");
      params.push(status);
    }
    if (startDate) {
      conditions.push("DATE(po.start_date) = ?");
      params.push(startDate);
    }
    if (endDate) {
      conditions.push("DATE(po.end_date) = ?");
      params.push(endDate);
    }
    if (sharePct) {
      conditions.push("po.ownership_percentage = ?");
      params.push(Number(sharePct));
    }
    if (documentNumber) {
      conditions.push("po.document_number LIKE ?");
      params.push(`%${documentNumber}%`);
    }
    if (registrationDate) {
      conditions.push("DATE(po.registration_date) = ?");
      params.push(registrationDate);
    }
    if (notes) {
      conditions.push("po.notes LIKE ?");
      params.push(`%${notes}%`);
    }
    if (createdAt) {
      conditions.push("DATE(po.created_at) = ?");
      params.push(createdAt);
    }
    if (updatedAt) {
      conditions.push("DATE(po.updated_at) = ?");
      params.push(updatedAt);
    }
    if (createdBy) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users cu WHERE cu.id = po.created_by AND cu.name LIKE ?)"
      );
      params.push(`%${createdBy}%`);
    }
    if (updatedBy) {
      conditions.push(
        "EXISTS (SELECT 1 FROM users uu WHERE uu.id = po.updated_by AND uu.name LIKE ?)"
      );
      params.push(`%${updatedBy}%`);
    }
    if (ownerName) {
      conditions.push("TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) LIKE ?");
      params.push(`%${ownerName}%`);
    }
    if (residentCode) {
      conditions.push("r.resident_code LIKE ?");
      params.push(`%${residentCode}%`);
    }
    if (mobile) {
      conditions.push("r.mobile LIKE ?");
      params.push(`%${mobile}%`);
    }
    if (search) {
      const like = `%${search}%`;
      conditions.push(
        "(TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) LIKE ? OR r.resident_code LIKE ? OR r.mobile LIKE ? OR p.property_number LIKE ? OR po.document_number LIKE ?)"
      );
      params.push(like, like, like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM property_owners po
       INNER JOIN properties p ON po.property_id = p.id
       INNER JOIN residents r ON po.resident_id = r.id
       LEFT JOIN users du ON po.document_uploaded_by = du.id
       ${whereClause}`,
      params
    );
    const total = Number(countRows[0]?.total || 0);

    const [rows] = await pool.query(
      `SELECT
        po.id,
        po.property_id,
        po.floor_id,
        pf.floor_name,
        pf.floor_number,
        pf.status AS floor_status,
        CASE WHEN po.floor_id IS NULL THEN 'whole_property' ELSE 'floor' END AS ownership_scope,
        po.resident_id,
        po.ownership_type,
        po.ownership_percentage,
        po.is_currently_residing,
        po.residing_updated_at,
        po.start_date,
        po.end_date,
        po.status,
        po.document_number,
        po.registration_date,
        po.document_url,
        po.document_name,
        po.document_size,
        po.document_uploaded_by,
        du.name AS document_uploaded_by_name,
        po.notes,
        po.created_at,
        po.updated_at,
        p.property_number,
        p.property_type,
        p.society_id,
        p.structure_id,
        ss.name AS structure_name,
        s.name AS society_name,
        s.theme_color AS society_color,
        cu.name AS created_by_name,
        uu.name AS updated_by_name,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS resident_name,
        r.mobile AS resident_mobile,
        r.email AS resident_email,
        r.resident_code
       FROM property_owners po
       INNER JOIN properties p ON po.property_id = p.id
       LEFT JOIN property_floors pf ON po.floor_id = pf.id
       LEFT JOIN society_structures ss ON p.structure_id = ss.id
       LEFT JOIN societies s ON p.society_id = s.id
       LEFT JOIN users cu ON po.created_by = cu.id
       LEFT JOIN users uu ON po.updated_by = uu.id
       INNER JOIN residents r ON po.resident_id = r.id
       LEFT JOIN users du ON po.document_uploaded_by = du.id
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
    return handleServerError(res, error, "Failed to fetch ownership records", 500, req);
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
        pf.floor_name,
        pf.floor_number,
        pf.status AS floor_status,
        CASE WHEN po.floor_id IS NULL THEN 'whole_property' ELSE 'floor' END AS ownership_scope,
        du.name AS document_uploaded_by_name,
        p.property_number,
        p.property_type,
        p.society_id,
        p.structure_id,
        ss.name AS structure_name,
        s.name AS society_name,
        s.theme_color AS society_color,
        cu.name AS created_by_name,
        uu.name AS updated_by_name,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS resident_name,
        r.mobile AS resident_mobile,
        r.email AS resident_email,
        r.resident_code
       FROM property_owners po
       INNER JOIN properties p ON po.property_id = p.id
       LEFT JOIN property_floors pf ON po.floor_id = pf.id
       LEFT JOIN society_structures ss ON p.structure_id = ss.id
       LEFT JOIN societies s ON p.society_id = s.id
       LEFT JOIN users cu ON po.created_by = cu.id
       LEFT JOIN users uu ON po.updated_by = uu.id
       LEFT JOIN users du ON po.document_uploaded_by = du.id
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
        po.floor_id,
        pf.floor_name,
        pf.floor_number,
        CASE WHEN po.floor_id IS NULL THEN 'whole_property' ELSE 'floor' END AS ownership_scope,
        po.resident_id,
        po.ownership_type,
        po.ownership_percentage,
        po.is_currently_residing,
        po.residing_updated_at,
        po.start_date,
        po.end_date,
        po.status,
        po.document_number,
        po.registration_date,
        po.document_url,
        po.document_name,
        po.document_size,
        po.document_uploaded_by,
        du.name AS document_uploaded_by_name,
        po.notes,
        po.created_at,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS resident_name,
        r.mobile AS resident_mobile,
        r.resident_code
       FROM property_owners po
       INNER JOIN residents r ON po.resident_id = r.id
       LEFT JOIN property_floors pf ON po.floor_id = pf.id
       LEFT JOIN users du ON po.document_uploaded_by = du.id
       WHERE po.property_id = ?
       ORDER BY po.start_date DESC, po.id DESC`,
      [record.property_id]
    );

    let statusHistory = [];
    try {
      const [shRows] = await pool.query(
        `SELECT osh.*, u.name AS changed_by_name
         FROM ownership_status_history osh
         LEFT JOIN users u ON osh.changed_by = u.id
         WHERE osh.ownership_id = ?
         ORDER BY osh.created_at DESC, osh.id DESC`,
        [id]
      );
      statusHistory = shRows;
    } catch {
      statusHistory = [];
    }

    return res.json({ data: record, history, statusHistory });
  } catch (error) {
    console.error("getOwnershipById error:", error);
    return handleServerError(res, error, "Failed to fetch ownership details", 500, req);
  }
};

export const getPropertyOwnershipHistory = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ message: scope.error.message });
    }

    const propertyId = parsePositiveInt(req.params.propertyId);
    if (!propertyId) {
      return res.status(400).json({ message: "Invalid property ID" });
    }

    const [propRows] = await pool.query(
      "SELECT id, society_id, property_number FROM properties WHERE id = ? LIMIT 1",
      [propertyId]
    );
    if (propRows.length === 0) {
      return res.status(404).json({ message: "Property not found" });
    }
    if (scope.societyId && propRows[0].society_id !== scope.societyId) {
      return res.status(403).json({ message: "Forbidden: cross-society access denied" });
    }

    const [history] = await pool.query(
      `SELECT
        po.*,
        pf.floor_name,
        pf.floor_number,
        CASE WHEN po.floor_id IS NULL THEN 'whole_property' ELSE 'floor' END AS ownership_scope,
        TRIM(CONCAT_WS(' ', r.first_name, NULLIF(r.last_name, ''))) AS resident_name,
        r.mobile AS resident_mobile,
        r.resident_code
       FROM property_owners po
       INNER JOIN residents r ON po.resident_id = r.id
       LEFT JOIN property_floors pf ON po.floor_id = pf.id
       LEFT JOIN users du ON po.document_uploaded_by = du.id
       WHERE po.property_id = ?
       ORDER BY po.status = 'active' DESC, po.start_date DESC, po.id DESC`,
      [propertyId]
    );

    const activeTotalPct = history
      .filter((h) => h.status === "active")
      .reduce((sum, h) => sum + Number(h.ownership_percentage || 0), 0);

    return res.json({
      success: true,
      data: history,
      summary: {
        activeTotalPercentage: Number(activeTotalPct.toFixed(2)),
        remainingPercentage: Number(Math.max(0, 100 - activeTotalPct).toFixed(2)),
      },
    });
  } catch (error) {
    console.error("getPropertyOwnershipHistory error:", error);
    return handleServerError(res, error, "Failed to fetch property ownership history", 500, req);
  }
};

export const getOwnershipStatusHistory = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ message: scope.error.message });
    }

    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ message: "Invalid ownership ID" });
    }

    const [existing] = await pool.query(
      "SELECT po.id, p.society_id FROM property_owners po INNER JOIN properties p ON po.property_id = p.id WHERE po.id = ? LIMIT 1",
      [id]
    );
    if (existing.length === 0) {
      return res.status(404).json({ message: "Ownership record not found" });
    }
    if (scope.societyId && existing[0].society_id !== scope.societyId) {
      return res.status(403).json({ message: "Forbidden: cross-society access denied" });
    }

    const [rows] = await pool.query(
      `SELECT osh.*, u.name AS changed_by_name
       FROM ownership_status_history osh
       LEFT JOIN users u ON osh.changed_by = u.id
       WHERE osh.ownership_id = ?
       ORDER BY osh.created_at DESC, osh.id DESC`,
      [id]
    );

    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("getOwnershipStatusHistory error:", error);
    return handleServerError(res, error, "Failed to fetch ownership status history", 500, req);
  }
};

export const createOwnership = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ success: false, message: scope.error.message });
    }

    const {
      society_id,
      property_id,
      floor_id = null,
      ownership_scope = null,
      resident_id,
      ownership_type = "primary",
      ownership_percentage = 100,
      status = "active",
      start_date,
      end_date = null,
      notes = null,
      document_number = null,
      registration_date = null,
    } = req.body || {};

    const societyId = scope.isSuperAdmin
      ? parsePositiveInt(society_id) || scope.societyId
      : scope.societyId;
    const propertyId = parsePositiveInt(property_id);
    const residentId = parsePositiveInt(resident_id);
    const requestedScope = ownership_scope ? String(ownership_scope).trim() : null;
    const parsedFloorId = requestedScope === "whole_property" ? null : parsePositiveInt(floor_id);
    if (requestedScope === "floor" && !parsedFloorId) {
      return res.status(400).json({
        success: false,
        message: "Please select a floor for floor-level ownership",
      });
    }
    const pct = Number(ownership_percentage);
    let documentUrl = req.body?.document_url || null;
    let documentName = null;
    let documentSize = null;
    let documentUploadedBy = null;
    if (req.file) {
      const uploaded = await uploadFileToS3(req.file, "ownership-documents");
      documentUrl = uploaded?.url || null;
      documentName = req.file.originalname || null;
      documentSize = req.file.size || null;
      documentUploadedBy = scope.userId || null;
    }

    if (!societyId || !propertyId || !residentId || !start_date) {
      return res.status(400).json({
        success: false,
        message: "society_id, property_id, resident_id, and start_date are required",
      });
    }

    if (!["primary", "co_owner"].includes(ownership_type)) {
      return res.status(400).json({
        success: false,
        message: "ownership_type must be primary or co_owner",
      });
    }

    if (!["active", "ended", "inactive"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "status must be active, ended, or inactive",
      });
    }

    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
      return res.status(400).json({
        success: false,
        message: "Ownership percentage must be greater than 0 and cannot exceed 100",
      });
    }

    if (status === "ended" && !end_date) {
      return res.status(400).json({
        success: false,
        message: "End date is required when status is ended",
      });
    }

    if (end_date && end_date < start_date) {
      return res.status(400).json({
        success: false,
        message: "End date cannot be earlier than start date",
      });
    }

    await conn.beginTransaction();

    // Validate property & resident belong to society
    const [propRows] = await conn.query(
      "SELECT id, society_id FROM properties WHERE id = ? AND society_id = ? LIMIT 1",
      [propertyId, societyId]
    );
    if (propRows.length === 0) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: "Selected property does not belong to the selected society",
      });
    }

    const [resRows] = await conn.query(
      "SELECT id FROM residents WHERE id = ? AND deleted_at IS NULL LIMIT 1",
      [residentId]
    );
    if (resRows.length === 0) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: "Selected resident not found",
      });
    }

    if (parsedFloorId) {
      const [floorRows] = await conn.query(
        "SELECT id, status, floor_name FROM property_floors WHERE id = ? AND society_id = ? AND property_id = ? LIMIT 1",
        [parsedFloorId, societyId, propertyId]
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
          message: "Only active floors are available for new ownership assignments",
        });
      }
    }

    let warning = null;
    if (status === "active") {
      const [allActiveOwners] = await conn.query(
        `SELECT id, floor_id, resident_id, ownership_type, ownership_percentage
         FROM property_owners
         WHERE society_id = ? AND property_id = ? AND status = 'active'
         FOR UPDATE`,
        [societyId, propertyId]
      );

      // Conflict prevention between whole-property and floor-level ownership
      if (parsedFloorId === null) {
        const hasFloorOwnership = allActiveOwners.some((o) => o.floor_id !== null);
        if (hasFloorOwnership) {
          await conn.rollback();
          return res.status(409).json({
            success: false,
            message:
              "Cannot assign whole-property ownership while active floor-level ownership records exist for this property",
          });
        }
      } else {
        const hasWholePropertyOwnership = allActiveOwners.some((o) => o.floor_id === null);
        if (hasWholePropertyOwnership) {
          await conn.rollback();
          return res.status(409).json({
            success: false,
            message:
              "Cannot assign floor-level ownership while active whole-property ownership exists for this property",
          });
        }
      }

      const activeOwners = allActiveOwners.filter((o) =>
        parsedFloorId === null
          ? o.floor_id === null
          : Number(o.floor_id) === parsedFloorId
      );

      if (activeOwners.some((o) => Number(o.resident_id) === residentId)) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          message: parsedFloorId
            ? "This resident already has an active ownership record for this floor"
            : "This resident already has an active ownership record for this property",
        });
      }

      if (
        ownership_type === "primary" &&
        activeOwners.some((o) => o.ownership_type === "primary")
      ) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          message: parsedFloorId
            ? "Only one active Primary Owner is allowed per floor at a time"
            : "Only one active Primary Owner is allowed per property at a time",
        });
      }

      const currentTotalPct = activeOwners.reduce(
        (sum, o) => sum + Number(o.ownership_percentage || 0),
        0
      );
      const nextTotalPct = Number((currentTotalPct + pct).toFixed(2));
      if (nextTotalPct > 100) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: `Combined active ownership percentage cannot exceed 100% (current active: ${currentTotalPct}%, remaining: ${Number((100 - currentTotalPct).toFixed(2))}%)`,
        });
      }
      if (nextTotalPct < 100) {
        warning = `Ownership distribution is incomplete (${nextTotalPct}% of 100% assigned)`;
      }
    }

    const isCurrentlyResidingVal =
      req.body.is_currently_residing === true ||
      req.body.is_currently_residing === "true" ||
      req.body.is_currently_residing === 1 ||
      req.body.is_currently_residing === "1"
        ? 1
        : 0;

    const [result] = await conn.query(
      `INSERT INTO property_owners
       (society_id, property_id, floor_id, resident_id, ownership_type, ownership_percentage, start_date, end_date, is_currently_residing, residing_updated_at, status, notes, document_number, registration_date, document_url, document_name, document_size, document_uploaded_by, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ${isCurrentlyResidingVal ? "CURRENT_TIMESTAMP" : "NULL"}, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        societyId,
        propertyId,
        parsedFloorId,
        residentId,
        ownership_type,
        pct,
        start_date,
        end_date || null,
        isCurrentlyResidingVal,
        status,
        notes ? String(notes).trim() : null,
        document_number ? String(document_number).trim() : null,
        registration_date || null,
        documentUrl,
        documentName,
        documentSize,
        documentUploadedBy,
        req.user?.userId ?? req.user?.id ?? null,
      ]
    );

    await conn.query(
      `INSERT INTO ownership_status_history
       (ownership_id, previous_status, new_status, effective_date, reason, notes, changed_by)
       VALUES (?, NULL, ?, ?, 'Ownership Created', ?, ?)`,
      [
        result.insertId,
        status,
        start_date,
        notes ? String(notes).trim() : null,
        scope.userId,
      ]
    );

    await logAudit(conn, {
      societyId,
      entityType: "ownership",
      entityId: result.insertId,
      action: "create",
      newStatus: status,
      changedBy: scope.userId,
    });

    await conn.commit();

    const [created] = await pool.query(
      "SELECT * FROM property_owners WHERE id = ? LIMIT 1",
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: "Ownership record created successfully",
      warning,
      data: created[0],
    });
  } catch (error) {
    await conn.rollback();
    console.error("createOwnership error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  } finally {
    conn.release();
  }
};

export const updateOwnership = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ success: false, message: scope.error.message });
    }

    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, message: "Invalid ownership ID" });
    }

    const body = req.body || {};
    await conn.beginTransaction();

    const [existingRows] = await conn.query(
      "SELECT * FROM property_owners WHERE id = ? LIMIT 1 FOR UPDATE",
      [id]
    );
    if (existingRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, message: "Ownership record not found" });
    }

    const existing = existingRows[0];
    if (scope.societyId && existing.society_id !== scope.societyId) {
      await conn.rollback();
      return res.status(403).json({ success: false, message: "Forbidden: cross-society access denied" });
    }

    const nextType = body.ownership_type ?? existing.ownership_type;
    const nextPropertyId =
      body.property_id !== undefined && body.property_id !== ""
        ? parsePositiveInt(body.property_id) || existing.property_id
        : existing.property_id;

    if (nextPropertyId !== existing.property_id) {
      const [propRows] = await conn.query(
        "SELECT id FROM properties WHERE id = ? AND society_id = ? LIMIT 1",
        [nextPropertyId, existing.society_id]
      );
      if (propRows.length === 0) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: "Selected property does not belong to this society",
        });
      }
    }

    const requestedScope = body.ownership_scope ? String(body.ownership_scope).trim() : null;
    const nextFloorId =
      requestedScope === "whole_property"
        ? null
        : body.floor_id !== undefined
        ? body.floor_id === "" || body.floor_id === null
          ? null
          : parsePositiveInt(body.floor_id)
        : existing.floor_id;

    if (requestedScope === "floor" && !nextFloorId) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: "Please select a floor for floor-level ownership",
      });
    }

    if (
      nextFloorId !== null &&
      (nextFloorId !== existing.floor_id || nextPropertyId !== existing.property_id)
    ) {
      const [floorRows] = await conn.query(
        "SELECT id, status FROM property_floors WHERE id = ? AND society_id = ? AND property_id = ? LIMIT 1",
        [nextFloorId, existing.society_id, nextPropertyId]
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
          message: "Only active floors are available for ownership assignments",
        });
      }
    }
    const nextPct =
      body.ownership_percentage !== undefined && body.ownership_percentage !== ""
        ? Number(body.ownership_percentage)
        : Number(existing.ownership_percentage);
    const nextStartDate = body.start_date || existing.start_date;
    const nextEndDate = body.end_date !== undefined ? body.end_date || null : existing.end_date;

    const existingStartStr =
      existing.start_date instanceof Date
        ? existing.start_date.toISOString().split("T")[0]
        : String(existing.start_date || "").slice(0, 10);
    const existingEndStr = existing.end_date
      ? existing.end_date instanceof Date
        ? existing.end_date.toISOString().split("T")[0]
        : String(existing.end_date).slice(0, 10)
      : null;

    if (
      existing.status === "ended" &&
      ((body.start_date && String(body.start_date).slice(0, 10) !== existingStartStr) ||
        (body.end_date !== undefined &&
          (body.end_date ? String(body.end_date).slice(0, 10) : null) !== existingEndStr))
    ) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: "Cannot modify start or end date of a historical (ended) ownership record",
      });
    }
    const nextNotes = body.notes !== undefined ? (body.notes ? String(body.notes).trim() : null) : existing.notes;
    const nextDocNumber =
      body.document_number !== undefined
        ? body.document_number
          ? String(body.document_number).trim()
          : null
        : existing.document_number;
    const nextRegDate =
      body.registration_date !== undefined
        ? body.registration_date || null
        : existing.registration_date;
    let nextDocUrl = body.document_url || existing.document_url;
    let nextDocName = existing.document_name || null;
    let nextDocSize = existing.document_size || null;
    let nextDocUploadedBy = existing.document_uploaded_by || null;
    if (body.remove_document === "true" || body.remove_document === true) {
      if (existing.document_url) {
        await deleteFileFromS3(existing.document_url).catch((err) => {
          console.error("Failed to delete old ownership document from S3:", err);
        });
      }
      nextDocUrl = null;
      nextDocName = null;
      nextDocSize = null;
      nextDocUploadedBy = null;
    }
    if (req.file) {
      const uploaded = await updateFileInS3(
        req.file,
        existing.document_url,
        "ownership-documents"
      );
      nextDocUrl = uploaded?.url || existing.document_url;
      nextDocName = req.file.originalname || null;
      nextDocSize = req.file.size || null;
      nextDocUploadedBy = scope.userId || null;
    }

    if (!Number.isFinite(nextPct) || nextPct <= 0 || nextPct > 100) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: "Ownership percentage must be greater than 0 and cannot exceed 100",
      });
    }

    if (nextEndDate && nextEndDate < nextStartDate) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: "End date cannot be earlier than start date",
      });
    }

    let warning = null;
    if (existing.status === "active") {
      const [allOtherActive] = await conn.query(
        `SELECT id, floor_id, ownership_type, ownership_percentage
         FROM property_owners
         WHERE society_id = ? AND property_id = ? AND status = 'active' AND id != ?
         FOR UPDATE`,
        [existing.society_id, nextPropertyId, id]
      );

      if (nextFloorId === null && allOtherActive.some((o) => o.floor_id !== null)) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          message:
            "Cannot switch to whole-property ownership while active floor-level ownership records exist for this property",
        });
      }
      if (nextFloorId !== null && allOtherActive.some((o) => o.floor_id === null)) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          message:
            "Cannot switch to floor-level ownership while active whole-property ownership exists for this property",
        });
      }

      const otherActive = allOtherActive.filter((o) =>
        nextFloorId === null ? o.floor_id === null : Number(o.floor_id) === nextFloorId
      );

      if (
        nextType === "primary" &&
        otherActive.some((o) => o.ownership_type === "primary")
      ) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          message: "Only one active Primary Owner is allowed per property at a time",
        });
      }

      const otherTotalPct = otherActive.reduce(
        (sum, o) => sum + Number(o.ownership_percentage || 0),
        0
      );
      const nextTotalPct = Number((otherTotalPct + nextPct).toFixed(2));
      if (nextTotalPct > 100) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: `Combined active ownership percentage cannot exceed 100% (other active: ${otherTotalPct}%, remaining: ${Number((100 - otherTotalPct).toFixed(2))}%)`,
        });
      }
      if (nextTotalPct < 100) {
        warning = `Ownership distribution is incomplete (${nextTotalPct}% of 100% assigned)`;
      }
    }

    const nextIsCurrentlyResiding =
      req.body.is_currently_residing !== undefined
        ? req.body.is_currently_residing === true ||
          req.body.is_currently_residing === "true" ||
          req.body.is_currently_residing === 1 ||
          req.body.is_currently_residing === "1"
          ? 1
          : 0
        : existing.is_currently_residing
          ? 1
          : 0;

    const residingChanged =
      nextIsCurrentlyResiding !== (existing.is_currently_residing ? 1 : 0);

    await conn.query(
      `UPDATE property_owners SET
        property_id = ?,
        floor_id = ?,
        ownership_type = ?,
        ownership_percentage = ?,
        start_date = ?,
        end_date = ?,
        is_currently_residing = ?,
        residing_updated_at = ${residingChanged ? "CURRENT_TIMESTAMP" : "residing_updated_at"},
        notes = ?,
        document_number = ?,
        registration_date = ?,
        document_url = ?,
        document_name = ?,
        document_size = ?,
        document_uploaded_by = ?,
        updated_by = ?
       WHERE id = ?`,
      [
        nextPropertyId,
        nextFloorId,
        nextType,
        nextPct,
        nextStartDate,
        nextEndDate,
        nextIsCurrentlyResiding,
        nextNotes,
        nextDocNumber,
        nextRegDate,
        nextDocUrl,
        nextDocName,
        nextDocSize,
        nextDocUploadedBy,
        req.user?.userId ?? req.user?.id ?? null,
        id,
      ]
    );

    await logAudit(conn, {
      societyId: existing.society_id,
      entityType: "ownership",
      entityId: id,
      action: "update",
      changedBy: scope.userId,
    });

    await conn.commit();

    const [updated] = await pool.query(
      "SELECT * FROM property_owners WHERE id = ? LIMIT 1",
      [id]
    );

    return res.json({
      success: true,
      message: "Ownership updated successfully",
      warning,
      data: updated[0],
    });
  } catch (error) {
    await conn.rollback();
    console.error("updateOwnership error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  } finally {
    conn.release();
  }
};

export const changeOwnershipStatus = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ success: false, message: scope.error.message });
    }

    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, message: "Invalid ownership ID" });
    }

    const { status, effective_date, reason, notes = null } = req.body || {};
    if (!["active", "ended"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "New status must be active or ended",
      });
    }
    if (!effective_date) {
      return res.status(400).json({
        success: false,
        message: "Effective date is required",
      });
    }
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({
        success: false,
        message: "Reason is required",
      });
    }

    await conn.beginTransaction();

    const [existingRows] = await conn.query(
      "SELECT * FROM property_owners WHERE id = ? LIMIT 1 FOR UPDATE",
      [id]
    );
    if (existingRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, message: "Ownership record not found" });
    }

    const existing = existingRows[0];
    if (scope.societyId && existing.society_id !== scope.societyId) {
      await conn.rollback();
      return res.status(403).json({ success: false, message: "Forbidden: cross-society access denied" });
    }

    if (existing.status === status) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: `Ownership is already ${status}`,
      });
    }

    const startDateStr =
      existing.start_date instanceof Date
        ? existing.start_date.toISOString().split("T")[0]
        : String(existing.start_date).slice(0, 10);

    if (effective_date < startDateStr) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: "Effective date cannot be earlier than the ownership start date",
      });
    }

    if (status === "active") {
      const [otherActive] = await conn.query(
        `SELECT id, resident_id, ownership_type, ownership_percentage
         FROM property_owners
         WHERE society_id = ? AND property_id = ? AND status = 'active' AND id != ?
         FOR UPDATE`,
        [existing.society_id, existing.property_id, id]
      );

      if (otherActive.some((o) => Number(o.resident_id) === Number(existing.resident_id))) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          message: "This resident already has another active ownership record for this property",
        });
      }

      if (
        existing.ownership_type === "primary" &&
        otherActive.some((o) => o.ownership_type === "primary")
      ) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          message: "Only one active Primary Owner is allowed per property at a time",
        });
      }

      const otherTotalPct = otherActive.reduce(
        (sum, o) => sum + Number(o.ownership_percentage || 0),
        0
      );
      if (otherTotalPct + Number(existing.ownership_percentage) > 100) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: `Cannot reactivate: combined ownership would exceed 100% (current active: ${otherTotalPct}%)`,
        });
      }
    }

    const nextEndDate = status === "ended" ? effective_date : null;
    await conn.query(
      "UPDATE property_owners SET status = ?, end_date = ? WHERE id = ?",
      [status, nextEndDate, id]
    );

    await conn.query(
      `INSERT INTO ownership_status_history
       (ownership_id, previous_status, new_status, effective_date, reason, notes, changed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        existing.status,
        status,
        effective_date,
        String(reason).trim(),
        notes ? String(notes).trim() : null,
        scope.userId,
      ]
    );

    await logAudit(conn, {
      societyId: existing.society_id,
      entityType: "ownership",
      entityId: id,
      action: "status_change",
      oldStatus: existing.status,
      newStatus: status,
      reason: String(reason).trim(),
      effectiveDate: effective_date,
      changedBy: scope.userId,
    });

    await conn.commit();

    return res.json({
      success: true,
      message: "Ownership status updated successfully",
    });
  } catch (error) {
    await conn.rollback();
    console.error("changeOwnershipStatus error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  } finally {
    conn.release();
  }
};

export const downloadOwnershipDocument = async (req, res) => {
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ message: scope.error.message });
    }

    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ message: "Invalid ownership ID" });
    }

    const [rows] = await pool.query(
      `SELECT po.document_url, p.society_id
       FROM property_owners po
       INNER JOIN properties p ON po.property_id = p.id
       WHERE po.id = ?
       LIMIT 1`,
      [id]
    );

    if (rows.length === 0 || !rows[0].document_url) {
      return res.status(404).json({ message: "Ownership document not found" });
    }
    if (scope.societyId && rows[0].society_id !== scope.societyId) {
      return res.status(403).json({ message: "Forbidden: cross-society access denied" });
    }

    const docUrl = rows[0].document_url;
    const fileName = docUrl.split("/").pop()?.split("?")[0] || "ownership-document";

    const upstream = await fetch(docUrl);
    if (!upstream.ok) {
      return res.status(502).json({ message: "Failed to fetch document from storage" });
    }

    const contentType = upstream.headers.get("content-type") || "application/octet-stream";
    const buffer = Buffer.from(await upstream.arrayBuffer());

    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    return res.send(buffer);
  } catch (error) {
    console.error("downloadOwnershipDocument error:", error);
    return handleServerError(res, error, "Failed to download ownership document", 500, req);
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
      `SELECT po.id, p.society_id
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
    await logAudit(pool, {
      societyId: rows[0].society_id,
      entityType: "ownership",
      entityId: id,
      action: "delete",
      changedBy: scope.userId,
    });

    return res.json({ message: "Ownership record deleted" });
  } catch (error) {
    console.error("deleteOwnership error:", error);
    return handleServerError(res, error, "Failed to delete ownership record", 500, req);
  }
};

export const transferPropertyOwnership = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const scope = await resolveSocietyScope(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ success: false, message: scope.error.message });
    }

    const {
      society_id,
      property_id,
      new_primary_owner_id,
      co_owners = [],
      transfer_date,
      ownership_percentage,
      notes = null,
    } = req.body || {};

    const societyId = scope.isSuperAdmin
      ? parsePositiveInt(society_id) || scope.societyId
      : scope.societyId;
    const propId = parsePositiveInt(property_id);
    const primaryOwnerId = parsePositiveInt(new_primary_owner_id);

    if (!societyId || !propId || !primaryOwnerId || !transfer_date) {
      return res.status(400).json({
        success: false,
        message: "society_id, property_id, new_primary_owner_id, and transfer_date are required",
      });
    }

    const coOwnersList = Array.isArray(co_owners) ? co_owners : [];
    const totalCoPct = coOwnersList.reduce(
      (sum, c) => sum + Number(c?.ownership_percentage || 0),
      0
    );
    const requestedPrimaryPct =
      ownership_percentage !== undefined && ownership_percentage !== ""
        ? Number(ownership_percentage)
        : Number((100 - totalCoPct).toFixed(2));

    if (!Number.isFinite(requestedPrimaryPct) || requestedPrimaryPct <= 0 || requestedPrimaryPct > 100) {
      return res.status(400).json({
        success: false,
        message: "Ownership percentage must be greater than 0 and cannot exceed 100",
      });
    }

    const combinedNewPct = Number((requestedPrimaryPct + totalCoPct).toFixed(2));
    if (combinedNewPct > 100) {
      return res.status(400).json({
        success: false,
        message: "Combined ownership percentage cannot exceed 100%",
      });
    }

    await conn.beginTransaction();

    // Validate property belongs to society
    const [propRows] = await conn.query(
      "SELECT id, society_id FROM properties WHERE id = ? AND society_id = ? LIMIT 1",
      [propId, societyId]
    );
    if (propRows.length === 0) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: "Selected property does not belong to the selected society",
      });
    }

    // Validate new primary owner exists
    const [residentRows] = await conn.query(
      "SELECT id FROM residents WHERE id = ? AND deleted_at IS NULL LIMIT 1",
      [primaryOwnerId]
    );
    if (residentRows.length === 0) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: "Selected new owner not found",
      });
    }

    // Lock active ownership rows for this property
    const [activeRows] = await conn.query(
      `SELECT id, resident_id, ownership_type, ownership_percentage, start_date, status
       FROM property_owners
       WHERE society_id = ? AND property_id = ? AND status = 'active'
       FOR UPDATE`,
      [societyId, propId]
    );

    // End current active primary/all owners (preserve history)
    for (const row of activeRows) {
      const startStr =
        row.start_date instanceof Date
          ? row.start_date.toISOString().split("T")[0]
          : String(row.start_date || "").slice(0, 10);
      if (startStr && transfer_date < startStr) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: `Transfer date cannot be earlier than existing ownership start date (${startStr})`,
        });
      }

      await conn.query(
        "UPDATE property_owners SET status = 'ended', end_date = ? WHERE id = ?",
        [transfer_date, row.id]
      );
      await conn.query(
        `INSERT INTO ownership_status_history
         (ownership_id, previous_status, new_status, effective_date, reason, notes, changed_by)
         VALUES (?, ?, 'ended', ?, 'Ownership Transferred', ?, ?)`,
        [row.id, row.status, transfer_date, notes ? String(notes).trim() : null, scope.userId]
      );
    }

    // Prevent duplicate resident IDs in new owners
    const seenResidents = new Set([primaryOwnerId]);
    for (const co of coOwnersList) {
      const coId = parsePositiveInt(co?.resident_id);
      if (!coId || seenResidents.has(coId)) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: "Duplicate or invalid co-owner resident in transfer request",
        });
      }
      seenResidents.add(coId);
    }

    // Create new primary owner record
    const [primaryInsert] = await conn.query(
      `INSERT INTO property_owners
       (society_id, property_id, resident_id, ownership_type, ownership_percentage, start_date, status, notes)
       VALUES (?, ?, ?, 'primary', ?, ?, 'active', ?)`,
      [societyId, propId, primaryOwnerId, requestedPrimaryPct, transfer_date, notes ? String(notes).trim() : null]
    );
    await conn.query(
      `INSERT INTO ownership_status_history
       (ownership_id, previous_status, new_status, effective_date, reason, notes, changed_by)
       VALUES (?, NULL, 'active', ?, 'Ownership Transferred', ?, ?)`,
      [primaryInsert.insertId, transfer_date, notes ? String(notes).trim() : null, scope.userId]
    );

    // Create co-owner records if provided
    for (const co of coOwnersList) {
      const coId = parsePositiveInt(co?.resident_id);
      const coPct = Number(co?.ownership_percentage || 0);
      if (coId && coPct > 0) {
        const [coRes] = await conn.query(
          "SELECT id FROM residents WHERE id = ? AND society_id = ? AND deleted_at IS NULL LIMIT 1",
          [coId, societyId]
        );
        if (coRes.length === 0) {
          await conn.rollback();
          return res.status(400).json({
            success: false,
            message: "Selected co-owner does not belong to this society",
          });
        }
        const [coInsert] = await conn.query(
          `INSERT INTO property_owners
           (society_id, property_id, resident_id, ownership_type, ownership_percentage, start_date, status, notes)
           VALUES (?, ?, ?, 'co_owner', ?, ?, 'active', ?)`,
          [societyId, propId, coId, coPct, transfer_date, notes ? String(notes).trim() : null]
        );
        await conn.query(
          `INSERT INTO ownership_status_history
           (ownership_id, previous_status, new_status, effective_date, reason, notes, changed_by)
           VALUES (?, NULL, 'active', ?, 'Ownership Transferred', ?, ?)`,
          [coInsert.insertId, transfer_date, notes ? String(notes).trim() : null, scope.userId]
        );
      }
    }

    await logAudit(conn, {
      societyId,
      entityType: "ownership",
      entityId: primaryInsert.insertId,
      action: "transfer",
      newStatus: "active",
      effectiveDate: transfer_date,
      reason: "Ownership Transferred",
      changedBy: scope.userId,
    });

    await conn.commit();

    const warning =
      combinedNewPct < 100
        ? `Ownership distribution is incomplete (${combinedNewPct}% of 100% assigned)`
        : null;

    return res.json({
      success: true,
      message: "Property ownership transferred successfully",
      warning,
    });
  } catch (error) {
    await conn.rollback();
    console.error("transferPropertyOwnership error:", error);
    return handleServerError(res, error, "Internal server error", 500, req);
  } finally {
    conn.release();
  }
};

export const endPropertyOwnership = async (req, res) => {
  const effectiveDate = req.body?.end_date || new Date().toISOString().slice(0, 10);
  req.body = {
    status: "ended",
    effective_date: effectiveDate,
    reason: req.body?.reason || "Ownership Ended",
    notes: req.body?.notes || null,
  };
  return changeOwnershipStatus(req, res);
};

export {
  assignPropertyOwner,
  updatePropertyOwnership,
};

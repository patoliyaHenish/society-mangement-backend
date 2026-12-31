import pool from "../config/db.js";

export const SOCIETY_STATUSES = ["pending", "active", "suspended", "inactive"];
export const STRUCTURE_STATUSES = ["active", "inactive"];
export const PROPERTY_STATUSES = ["active", "on_hold", "inactive"];
export const OCCUPANCY_STATUSES = ["occupied", "vacant"];
export const RESIDENT_STATUSES = ["active", "inactive", "moved_out", "suspended"];

/**
 * Record a status transition in `status_history`.
 * Does not insert duplicate rows when `oldStatus === newStatus`.
 */
export const recordStatusHistory = async (
  db,
  {
    societyId = null,
    entityType,
    entityId,
    oldStatus = null,
    newStatus,
    reason = null,
    effectiveDate = null,
    changedBy = null,
  }
) => {
  if (!entityType || !entityId || !newStatus) return;
  if (oldStatus !== null && String(oldStatus) === String(newStatus)) return;

  const runner = db || pool;
  try {
    await runner.query(
      `INSERT INTO audit_logs
        (society_id, entity_type, entity_id, action, old_status, new_status, reason, effective_date, changed_by)
       VALUES (?, ?, ?, 'status_change', ?, ?, ?, ?, ?)`,
      [
        societyId || null,
        entityType,
        entityId,
        oldStatus || null,
        String(newStatus),
        reason ? String(reason).trim() : null,
        effectiveDate || null,
        changedBy || null,
      ]
    );
  } catch (err) {
    // Non-fatal if migration hasn't been executed yet
    console.error("recordStatusHistory error:", err?.message || err);
  }
};

/**
 * Fetch status history rows for a given entity with changer name.
 */
export const getStatusHistoryForEntity = async (entityType, entityId) => {
  try {
    const [rows] = await pool.query(
      `SELECT al.id, al.society_id, al.entity_type, al.entity_id,
              al.old_status, al.new_status, al.reason, al.effective_date,
              al.changed_by, u.name AS changed_by_name, al.created_at
       FROM audit_logs al
       LEFT JOIN users u ON al.changed_by = u.id
       WHERE al.entity_type = ? AND al.entity_id = ?
       ORDER BY al.created_at DESC, al.id DESC`,
      [entityType, entityId]
    );
    return rows;
  } catch {
    return [];
  }
};

/**
 * Record any audit log event (create, update, status_change, occupancy_change,
 * soft_delete, restore, permanent_delete, etc.) in `audit_logs`.
 */
export const logAudit = async (
  db,
  {
    societyId = null,
    entityType,
    entityId,
    action,
    oldStatus = null,
    newStatus = null,
    reason = null,
    effectiveDate = null,
    changedBy = null,
  }
) => {
  if (!entityType || !entityId || !action) return;
  const runner = db || pool;
  try {
    await runner.query(
      `INSERT INTO audit_logs
        (society_id, entity_type, entity_id, action, old_status, new_status, reason, effective_date, changed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        societyId || null,
        entityType,
        entityId,
        action,
        oldStatus || null,
        newStatus || null,
        reason ? String(reason).trim() : null,
        effectiveDate || null,
        changedBy || null,
      ]
    );
  } catch (err) {
    if (
      err?.code === "ER_NO_REFERENCED_ROW_2" &&
      societyId &&
      String(err?.message || "").includes("fk_ral_society")
    ) {
      try {
        await runner.query(
          `INSERT INTO audit_logs
            (society_id, entity_type, entity_id, action, old_status, new_status, reason, effective_date, changed_by)
           VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            entityType,
            entityId,
            action,
            oldStatus || null,
            newStatus || null,
            reason ? String(reason).trim() : null,
            effectiveDate || null,
            changedBy || null,
          ]
        );
        return;
      } catch (retryErr) {
        console.error("logAudit retry error:", retryErr?.message || retryErr);
        return;
      }
    }
    console.error("logAudit error:", err?.message || err);
  }
};

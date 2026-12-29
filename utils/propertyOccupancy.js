import pool from "../config/db.js";
import { logAudit } from "./statusHistory.js";

/**
 * Recompute and sync `properties.occupancy_status` based on active
 * ownership (`property_owners`) and tenancy (`property_tenants`) records.
 *
 * A property is considered `occupied` if it has at least one active owner
 * or active tenant whose resident record is active and not deleted;
 * otherwise it is `vacant`.
 */
export const syncPropertyOccupancy = async (
  db,
  propertyId,
  { changedBy = null, reason = "auto_sync" } = {}
) => {
  if (!propertyId) return null;

  const runner = db || pool;
  try {
    const [propRows] = await runner.query(
      "SELECT id, society_id, occupancy_status FROM properties WHERE id = ? LIMIT 1",
      [propertyId]
    );
    if (propRows.length === 0) return null;

    const property = propRows[0];
    const [countRows] = await runner.query(
      `SELECT (
         EXISTS (
           SELECT 1
           FROM property_owners po
           INNER JOIN residents r ON r.id = po.resident_id
           WHERE po.property_id = ?
             AND po.status = 'active'
             AND r.deleted_at IS NULL
             AND r.status = 'active'
         )
         OR EXISTS (
           SELECT 1
           FROM property_tenants pt
           INNER JOIN residents r ON r.id = pt.resident_id
           WHERE pt.property_id = ?
             AND pt.status = 'active'
             AND r.deleted_at IS NULL
             AND r.status = 'active'
         )
       ) AS is_occupied`,
      [propertyId, propertyId]
    );

    const nextOccupancy = Number(countRows[0]?.is_occupied) === 1 ? "occupied" : "vacant";
    if (nextOccupancy === property.occupancy_status) {
      return nextOccupancy;
    }

    await runner.query(
      `UPDATE properties
       SET occupancy_status = ?,
           occupancy_updated_at = CURRENT_TIMESTAMP,
           occupancy_updated_by = ?
       WHERE id = ?`,
      [nextOccupancy, changedBy || null, propertyId]
    );

    await logAudit(runner, {
      societyId: property.society_id,
      entityType: "property",
      entityId: propertyId,
      action: "occupancy_change",
      oldStatus: property.occupancy_status,
      newStatus: nextOccupancy,
      reason,
      changedBy: changedBy || null,
    });

    return nextOccupancy;
  } catch (err) {
    console.error("syncPropertyOccupancy error:", err?.message || err);
    return null;
  }
};

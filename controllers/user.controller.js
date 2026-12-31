import { handleServerError } from "../utils/erroHandler.js";
import bcrypt from "bcryptjs";
import pool from "../config/db.js";
import { recordStatusHistory } from "../utils/statusHistory.js";

export const createResidentOwner = async (req, res) => {
  try {
    const {
      name,
      email = null,
      mobile = null,
      password,
      society_id,
      status = "active",
    } = req.body;

    if (!name || !password || (!email && !mobile)) {
      return res.status(400).json({
        success: false,
        message: "Name, password, and either email or mobile are required",
      });
    }

    const [roleRows] = await pool.query(
      "SELECT id FROM roles WHERE roleName = 'resident_owner' LIMIT 1"
    );
    if (roleRows.length === 0) {
      return res.status(400).json({
        success: false,
        message: "resident_owner role not found",
      });
    }

    const roleId = roleRows[0].id;

    if (society_id) {
      const [existingAdmin] = await pool.query(
        "SELECT id FROM users WHERE society_id = ? AND role_id = ? AND deleted_at IS NULL LIMIT 1",
        [society_id, roleId]
      );
      if (existingAdmin.length > 0) {
        return res.status(409).json({
          success: false,
          message: "An admin already exists for this society",
        });
      }
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const [result] = await pool.query(
      `INSERT INTO users (role_id, society_id, name, email, mobile, password, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        roleId,
        society_id || null,
        name,
        email || null,
        mobile || null,
        hashedPassword,
        status,
      ]
    );

    const [rows] = await pool.query(
      `SELECT u.id, u.name, u.email, u.mobile, u.role_id, u.society_id, u.status, r.roleName
       FROM users u
       LEFT JOIN roles r ON u.role_id = r.id
       WHERE u.id = ? LIMIT 1`,
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: "Resident owner created successfully",
      user: rows[0],
    });
  } catch (error) {
    console.error("Create resident owner error:", error);
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "Email or mobile already exists",
      });
    }
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};

export const updateResidentOwner = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, mobile, password, status } = req.body;

    const [existing] = await pool.query(
      "SELECT id, status FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1",
      [id]
    );
    if (existing.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Admin not found",
      });
    }

    const hashedPassword = password ? await bcrypt.hash(password, 10) : null;
    const statusChanged = status && status !== existing[0].status;

    await pool.query(
      `UPDATE users SET
        name = COALESCE(?, name),
        email = ?,
        mobile = ?,
        password = COALESCE(?, password),
        status = COALESCE(?, status),
        status_updated_at = ${statusChanged ? "CURRENT_TIMESTAMP" : "status_updated_at"}
       WHERE id = ? AND deleted_at IS NULL`,
      [
        name ?? null,
        email || null,
        mobile || null,
        hashedPassword,
        status ?? null,
        id,
      ]
    );

    if (statusChanged) {
      await recordStatusHistory(pool, {
        societyId: existing.society_id || null,
        entityType: "user",
        entityId: Number(id),
        oldStatus: existing.status,
        newStatus: status,
        reason: req.body.reason || null,
        effectiveDate: req.body.effective_date || null,
        changedBy: req.user?.userId ?? req.user?.id ?? null,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Society admin updated successfully",
    });
  } catch (error) {
    console.error("Update resident owner error:", error);
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "Email or mobile already exists",
      });
    }
    return handleServerError(res, error, "Internal server error", 500, req);
  }
};


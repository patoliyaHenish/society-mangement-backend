import pool from "../config/db.js";
import { handleNotFoundError, handleServerError } from "../utils/erroHandler.js";

export const listApiErrors = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const offset = (page - 1) * limit;

    const id = req.query.id ? parseInt(req.query.id, 10) : null;
    const errorType = String(req.query.error_type || "").trim();
    const statusCode = req.query.status_code ? parseInt(req.query.status_code, 10) : null;
    const method = String(req.query.method || "").trim().toUpperCase();
    const ipAddress = String(req.query.ip_address || "").trim();
    const createdAt = String(req.query.created_at || "").trim();
    const apiUrl = String(req.query.api_url || "").trim();
    const user = String(req.query.user || "").trim();
    const paramsFilter = String(req.query.params || "").trim();
    const queryFilter = String(req.query.query || "").trim();
    const message = String(req.query.message || "").trim();
    const errorMessage = String(req.query.error_message || "").trim();
    const errorStack = String(req.query.error_stack || "").trim();

    const conditions = [];
    const params = [];

    if (id && !Number.isNaN(id)) {
      conditions.push("ae.id = ?");
      params.push(id);
    }
    if (errorType) {
      conditions.push("ae.error_type = ?");
      params.push(errorType);
    }
    if (statusCode && !Number.isNaN(statusCode)) {
      conditions.push("ae.status_code = ?");
      params.push(statusCode);
    }
    if (method) {
      conditions.push("ae.method = ?");
      params.push(method);
    }
    if (ipAddress) {
      conditions.push("ae.ip_address LIKE ?");
      params.push(`%${ipAddress}%`);
    }
    if (createdAt) {
      conditions.push("DATE(ae.created_at) = ?");
      params.push(createdAt);
    }
    if (apiUrl) {
      conditions.push("ae.api_url LIKE ?");
      params.push(`%${apiUrl}%`);
    }
    if (user) {
      conditions.push(
        "(u.name LIKE ? OR u.email LIKE ? OR CAST(ae.user_id AS CHAR) LIKE ?)"
      );
      const like = `%${user}%`;
      params.push(like, like, like);
    }
    if (paramsFilter) {
      conditions.push("CAST(ae.params AS CHAR) LIKE ?");
      params.push(`%${paramsFilter}%`);
    }
    if (queryFilter) {
      conditions.push("CAST(ae.query AS CHAR) LIKE ?");
      params.push(`%${queryFilter}%`);
    }
    if (message) {
      conditions.push("ae.message LIKE ?");
      params.push(`%${message}%`);
    }
    if (errorMessage) {
      conditions.push("ae.error_message LIKE ?");
      params.push(`%${errorMessage}%`);
    }
    if (errorStack) {
      conditions.push("ae.error_stack LIKE ?");
      params.push(`%${errorStack}%`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM api_error ae
       LEFT JOIN users u ON u.id = ae.user_id
       ${whereClause}`,
      params
    );
    const total = countRows[0]?.total || 0;

    const [rows] = await pool.query(
      `SELECT
        ae.id,
        ae.error_type,
        ae.status_code,
        ae.message,
        ae.error_message,
        ae.error_stack,
        ae.method,
        ae.api_url,
        ae.user_id,
        ae.ip_address,
        ae.params,
        ae.query,
        ae.created_at,
        u.name AS user_name,
        u.email AS user_email
       FROM api_error ae
       LEFT JOIN users u ON u.id = ae.user_id
       ${whereClause}
       ORDER BY ae.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return res.status(200).json({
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
    return handleServerError(res, error, "Failed to fetch API error logs", 500, req);
  }
};

export const deleteApiError = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id || Number.isNaN(id)) {
      return handleNotFoundError(res, "Invalid API error ID", 400);
    }

    const [result] = await pool.query("DELETE FROM api_error WHERE id = ?", [id]);
    if (result.affectedRows === 0) {
      return handleNotFoundError(res, "API error log not found", 404);
    }

    return res.status(200).json({
      success: true,
      message: "API error log deleted successfully",
    });
  } catch (error) {
    return handleServerError(res, error, "Failed to delete API error log", 500, req);
  }
};

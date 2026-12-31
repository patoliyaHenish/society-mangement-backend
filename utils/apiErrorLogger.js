import pool from "../config/db.js";

/**
 * Logs an API error into the `api_error` table.
 * Safe: never throws so it will not crash request handling if DB is unavailable.
 */
export const logApiError = async ({
  errorType = "server_error",
  statusCode = 500,
  message = null,
  error = null,
  req = null,
}) => {
  try {
    const errorMessage = error ? String(error?.message || error) : null;
    const errorStack = error?.stack ? String(error.stack).slice(0, 4000) : null;
    const userId = req?.user?.userId || req?.user?.user_id || req?.user?.id || null;
    const apiUrl = req?.originalUrl || req?.url || null;
    const method = req?.method || null;
    const ip =
      req?.ip ||
      req?.headers?.["x-forwarded-for"] ||
      req?.socket?.remoteAddress ||
      null;

    await pool.query(
      `INSERT INTO api_error
        (error_type, status_code, message, error_message, error_stack, method, api_url, user_id, ip_address, params, query)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        errorType,
        statusCode,
        message ? String(message).slice(0, 500) : null,
        errorMessage,
        errorStack,
        method,
        apiUrl ? String(apiUrl).slice(0, 500) : null,
        userId ? Number(userId) || null : null,
        ip ? String(ip).slice(0, 64) : null,
        req?.params ? JSON.stringify(req.params) : null,
        req?.query ? JSON.stringify(req.query) : null,
      ]
    );
  } catch (logErr) {
    console.error("[apiErrorLogger] Failed to insert api_error log:", logErr?.message || logErr);
  }
};

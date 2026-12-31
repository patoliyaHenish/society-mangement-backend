import { logApiError } from "./apiErrorLogger.js";

const buildError = (message, statusCode, extra = {}) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  Object.assign(err, extra);
  return err;
};

const isDbConnectionError = (error) => {
  if (!error) return false;
  const code = String(error?.code || "");
  const msg = String(error?.message || error || "").toLowerCase();
  return (
    code === "ECONNREFUSED" ||
    code === "ETIMEDOUT" ||
    code === "PROTOCOL_CONNECTION_LOST" ||
    code === "ENOTFOUND" ||
    msg.includes("econnrefused") ||
    msg.includes("connect etimedout") ||
    msg.includes("connection lost")
  );
};

export const handleValidationError = (
  res,
  message = "Validation error",
  statusCode = 400,
  errors = []
) => {
  if (!res || typeof res.status !== "function") {
    throw buildError(message, statusCode, { errors });
  }
  return res.status(statusCode).json({
    success: false,
    message,
    errors,
  });
};

export const handleAuthError = (
  res,
  message = "Authentication failed",
  statusCode = 401
) => {
  if (!res || typeof res.status !== "function") {
    throw buildError(message, statusCode);
  }
  return res.status(statusCode).json({
    success: false,
    message,
  });
};

export const handleForbiddenError = (
  res,
  message = "You do not have permission to perform this action.",
  statusCode = 403
) => {
  if (!res || typeof res.status !== "function") {
    throw buildError(message, statusCode);
  }
  return res.status(statusCode).json({
    success: false,
    message,
  });
};

export const handleNotFoundError = (
  res,
  message = "Resource not found",
  statusCode = 404
) => {
  if (!res || typeof res.status !== "function") {
    throw buildError(message, statusCode);
  }
  return res.status(statusCode).json({
    success: false,
    message,
  });
};

export const handleConflictError = (
  res,
  message = "Resource already exists",
  statusCode = 409
) => {
  if (!res || typeof res.status !== "function") {
    throw buildError(message, statusCode);
  }
  return res.status(statusCode).json({
    success: false,
    message,
  });
};

export const handleServerError = (
  res,
  error,
  message = "Internal server error",
  statusCode = 500,
  req = null
) => {
  if (!res || typeof res.status !== "function") {
    throw buildError(message, statusCode, { originalError: error });
  }

  let resolvedStatus = statusCode;
  let resolvedMessage = message;
  let errorType = "server_error";

  if (isDbConnectionError(error)) {
    resolvedStatus = 503;
    resolvedMessage =
      "Service temporarily unavailable. Database connection is being restored.";
    errorType = "db_connection_error";
  } else if (error?.code === "ER_DUP_ENTRY") {
    resolvedStatus = 409;
    resolvedMessage = message !== "Internal server error" ? message : "Duplicate entry already exists.";
    errorType = "duplicate_entry";
  } else if (error?.code === "ER_NO_REFERENCED_ROW_2") {
    resolvedStatus = 400;
    resolvedMessage = message !== "Internal server error" ? message : "Referenced record does not exist.";
    errorType = "foreign_key_error";
  } else if (error?.code === "ER_ROW_IS_REFERENCED_2") {
    resolvedStatus = 409;
    resolvedMessage =
      message !== "Internal server error"
        ? message
        : "Cannot delete record because it is referenced by other records.";
    errorType = "foreign_key_constraint";
  } else if (error?.name === "ValidationError") {
    resolvedStatus = 400;
    resolvedMessage = error.message || "Validation error";
    errorType = "validation_error";
  } else if (error?.name === "JsonWebTokenError" || error?.name === "TokenExpiredError") {
    resolvedStatus = 401;
    resolvedMessage = error.name === "TokenExpiredError" ? "Token expired." : "Invalid token.";
    errorType = "auth_error";
  }

  logApiError({
    errorType,
    statusCode: resolvedStatus,
    message: resolvedMessage,
    error,
    req,
  });

  return res.status(resolvedStatus).json({
    success: false,
    message: resolvedMessage,
    ...(process.env.NODE_ENV === "development"
      ? { error: error?.message || error }
      : {}),
  });
};

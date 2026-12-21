export const handleValidationError = (res, message = "Validation error", statusCode = 400, errors = []) => {
    if (!res || typeof res.status !== "function") {
        const err = new Error(message);
        err.statusCode = statusCode;
        err.errors = errors;
        throw err;
    }

    return res.status(statusCode).json({
        success: false,
        message,
        errors,
    });
};

export const handleAuthError = (res, message = "Authentication failed", statusCode = 401) => {
    if (!res || typeof res.status !== "function") {
        const err = new Error(message);
        err.statusCode = statusCode;
        throw err;
    }

    return res.status(statusCode).json({
        success: false,
        message,
    });
};

export const handleNotFoundError = (res, message = "Resource not found", statusCode = 404) => {
    if (!res || typeof res.status !== "function") {
        const err = new Error(message);
        err.statusCode = statusCode;
        throw err;
    }

    return res.status(statusCode).json({
        success: false,
        message,
    });
};

import { logFailedEvent } from './logger.js';

/**
 * Checks if an error is a Prisma database connection error.
 * These errors should never be exposed to the client directly.
 */
const isPrismaConnectionError = (error) => {
    if (!error) return false;
    const msg = String(error?.message || error || '').toLowerCase();
    return (
        msg.includes('can\'t reach database server') ||
        msg.includes('connect etimedout') ||
        msg.includes('econnrefused') ||
        msg.includes('getaddrinfo') ||
        msg.includes('database server') ||
        msg.includes('prisma') && msg.includes('connect') ||
        error?.code === 'P1001' || // Prisma: can't reach database server
        error?.code === 'P1002' || // Prisma: timed out
        error?.code === 'P1017'    // Prisma: server closed connection
    );
};

export const handleServerError = (res, error, message = "Internal server error", statusCode = 500, req = null) => {
    if (!res || typeof res.status !== "function") {
        const err = new Error(message);
        err.statusCode = statusCode;
        err.originalError = error;
        throw err;
    }

    // Log the error to the database (safe — won't crash if DB is down)
    try {
        logFailedEvent({
            type: 'api_error',
            details: {
                message,
                error: error?.message || error,
                stack: error?.stack,
                path: req?.originalUrl || req?.url,
                method: req?.method,
                params: req?.params,
                query: req?.query
            },
            userId: req?.user?.userId || req?.user?.user_id,
            ip: req?.ip,
            apiUrl: req?.originalUrl || req?.url
        });
    } catch (logErr) {
        // Silently handle — if logging itself fails (e.g. DB is down), don't compound the error
        console.error("[handleServerError] Failed to log error event:", logErr?.message || logErr);
    }

    // Mask Prisma connection errors: never expose raw DB connection details
    if (isPrismaConnectionError(error)) {
        console.error('[DB_CONNECTION_ERROR]', error?.message || error);
        return res.status(503).json({
            success: false,
            message: 'Service temporarily unavailable. Database connection is being restored.',
            error: 'Database connection is not available. Please try again in a few moments.',
        });
    }

    return res.status(statusCode).json({
        success: false,
        message,
        error: process.env.NODE_ENV === 'development' ? (error?.message || error) : message,
    });
};

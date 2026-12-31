import { handleServerError, handleValidationError } from "../utils/erroHandler.js";

export const validate = (schema) => {
  return async (req, res, next) => {
    try {
      req.body = await schema.validate(req.body || {}, {
        abortEarly: false,
        stripUnknown: false,
      });
      next();
    } catch (error) {
      if (error.name === "ValidationError") {
        const errors = {};
        for (const err of error.inner || []) {
          if (err.path && !errors[err.path]) {
            errors[err.path] = err.message;
          }
        }
        return handleValidationError(
          res,
          error.errors?.[0] || "Validation failed",
          400,
          errors
        );
      }
      return handleServerError(res, error, "Internal server error", 500, req);
    }
  };
};

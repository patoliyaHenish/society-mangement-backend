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
        return res.status(400).json({
          success: false,
          message: error.errors?.[0] || "Validation failed",
          errors,
        });
      }
      return res.status(500).json({
        success: false,
        message: "Internal server error",
      });
    }
  };
};

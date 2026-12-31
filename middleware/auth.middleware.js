import jwt from "jsonwebtoken";
import { handleAuthError } from "../utils/erroHandler.js";

export const authenticate = async (req, res, next) => {
  try {
    let token = req.cookies?.accessToken;
    
    if (!token) {
      return handleAuthError(res, "Not authenticated");
    }

    const decoded = jwt.verify(token, process.env.SESSION_SECRET || "secret");
    req.user = decoded;
    next();
  } catch (error) {
    return handleAuthError(
      res,
      error?.name === "TokenExpiredError" ? "Token expired" : "Invalid token"
    );
  }
};
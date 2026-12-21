import jwt from "jsonwebtoken";

export const authenticate = async (req, res, next) => {
  try {
    let token = req.cookies?.accessToken;
    
    if (!token) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const decoded = jwt.verify(token, process.env.SESSION_SECRET || "secret");
    req.user = decoded;
    next();
  } catch (error) {
    return res.status(401).json({ error: "Invalid token" });
  }
  };
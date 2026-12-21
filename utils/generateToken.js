import jwt from "jsonwebtoken";
import dotenv from "dotenv";
dotenv.config();

const TOKEN_EXPIRY_DAYS = 60;
const TOKEN_MAX_AGE_MS = TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000;
const JWT_SECRET = process.env.SESSION_SECRET || "secret";

export const setTokenCookie = (res, user) => {
  const token = jwt.sign(
    { userId: user.id, email: user.email, roleId: user.roleId },
    JWT_SECRET,
    { expiresIn: `${TOKEN_EXPIRY_DAYS}d` }
  );

  const isProduction = process.env.NODE_ENV === "production" ||
    (process.env.FRONTEND_URL && !process.env.FRONTEND_URL.includes("localhost"));

  res.cookie("accessToken", token, {
    httpOnly: true,
    maxAge: TOKEN_MAX_AGE_MS,
    expires: new Date(Date.now() + TOKEN_MAX_AGE_MS),
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
  });
  
  return token;
};

export const clearTokenCookie = (res) => {
  const isProduction = process.env.NODE_ENV === "production" ||
    (process.env.FRONTEND_URL && !process.env.FRONTEND_URL.includes("localhost"));

  res.cookie("accessToken", "", {
    httpOnly: true,
    expires: new Date(0),
    maxAge: 0,
    path: "/",
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
  });
};


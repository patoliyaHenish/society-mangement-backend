import bcrypt from "bcryptjs";
import pool from "../config/db.js";
import { clearTokenCookie, setTokenCookie } from "../utils/generateToken.js";

export const login = async (req, res) => {
  try {
    const { email, mobile, identifier, password } = req.body;
    const loginValue = (identifier || email || mobile || "").trim();

    if (!loginValue || !password) {
      return res.status(400).json({
        success: false,
        message: "Email/mobile and password are required",
      });
    }

    const [rows] = await pool.query(
      `SELECT u.id, u.role_id, u.name, u.email, u.mobile, u.password, u.profile_image, u.status, r.roleName
       FROM users u
       LEFT JOIN roles r ON u.role_id = r.id
       WHERE (u.email = ? OR u.mobile = ?) AND u.deleted_at IS NULL
       LIMIT 1`,
      [loginValue, loginValue]
    );

    const user = rows[0];
    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
      });
    }

    if (user.status !== "active") {
      return res.status(403).json({
        success: false,
        message: `Account is ${user.status}`,
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
      });
    }

    await pool.query(
      "UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?",
      [user.id]
    );

    const token = setTokenCookie(res, user);

    return res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        mobile: user.mobile,
        roleId: user.role_id,
        role: user.roleName,
        profileImage: user.profile_image,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const getProfile = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT u.id, u.role_id, u.name, u.email, u.mobile, u.profile_image, u.status, u.last_login_at, r.roleName
       FROM users u
       LEFT JOIN roles r ON u.role_id = r.id
       WHERE u.id = ? AND u.deleted_at IS NULL
       LIMIT 1`,
      [req.user.userId ?? req.user.id]
    );

    const user = rows[0];
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const [permRows] = await pool.query(
      `SELECT p.permissionName
       FROM role_permissions rp
       INNER JOIN permissions p ON rp.permissionId = p.id
       WHERE rp.roleId = ?`,
      [user.role_id]
    );

    return res.status(200).json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        mobile: user.mobile,
        role: user.roleName,
        profileImage: user.profile_image,
        permissions: permRows.map((p) => p.permissionName),
      },
    });
  } catch (error) {
    console.error("Get profile error:", error);
    return res.status(401).json({
      success: false,
      message: "Invalid or expired token",
    });
  }
};

export const logout = (_req, res) => {
  clearTokenCookie(res);
  return res.status(200).json({
    success: true,
    message: "Logged out successfully",
  });
};
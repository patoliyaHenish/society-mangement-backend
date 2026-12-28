import bcrypt from "bcryptjs";
import pool from "../config/db.js";
import { updateFileInS3 } from "../utils/s3.js";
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


export const changePassword = async (req, res) => {
  try {
    const userId = req.user?.userId ?? req.user?.id;
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Not authenticated",
      });
    }

    const { currentPassword, newPassword, confirmPassword } = req.body || {};

    if (!currentPassword || !newPassword || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Current password, new password, and confirm password are required",
      });
    }

    if (String(newPassword).length < 6) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 6 characters",
      });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "New password and confirm password do not match",
      });
    }

    const [rows] = await pool.query(
      "SELECT id, password FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1",
      [userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const isMatch = await bcrypt.compare(currentPassword, rows[0].password);
    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: "Current password is incorrect",
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await pool.query("UPDATE users SET password = ? WHERE id = ?", [
      hashedPassword,
      userId,
    ]);

    return res.json({
      success: true,
      message: "Password changed successfully",
    });
  } catch (error) {
    console.error("Change password error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};


export const updateProfile = async (req, res) => {
  try {
    const userId = req.user?.userId ?? req.user?.id;
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Not authenticated",
      });
    }

    const { name, email, mobile, profile_image, profileImage } = req.body || {};
    const trimmedName = String(name || "").trim();
    const trimmedEmail = String(email || "").trim();
    const trimmedMobile = mobile !== undefined && mobile !== null ? String(mobile).trim() : null;
    let nextProfileImage =
      profile_image !== undefined
        ? profile_image
        : profileImage !== undefined
          ? profileImage
          : undefined;

    if (req.file) {
      const [currentRows] = await pool.query(
        "SELECT profile_image FROM users WHERE id = ? LIMIT 1",
        [userId]
      );
      const oldProfileImage = currentRows[0]?.profile_image || null;
      const uploaded = await updateFileInS3(req.file, oldProfileImage, "profiles");
      if (uploaded?.url) {
        nextProfileImage = uploaded.url;
      }
    }

    if (!trimmedName || !trimmedEmail) {
      return res.status(400).json({
        success: false,
        message: "Name and email are required",
      });
    }

    const [dupRows] = await pool.query(
      "SELECT id FROM users WHERE email = ? AND id != ? AND deleted_at IS NULL LIMIT 1",
      [trimmedEmail, userId]
    );
    if (dupRows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Email is already in use by another account",
      });
    }

    if (nextProfileImage !== undefined) {
      await pool.query(
        "UPDATE users SET name = ?, email = ?, mobile = ?, profile_image = ? WHERE id = ?",
        [trimmedName, trimmedEmail, trimmedMobile || null, nextProfileImage || null, userId]
      );
    } else {
      await pool.query(
        "UPDATE users SET name = ?, email = ?, mobile = ? WHERE id = ?",
        [trimmedName, trimmedEmail, trimmedMobile || null, userId]
      );
    }

    const [updatedRows] = await pool.query(
      `SELECT u.id, u.name, u.email, u.mobile, u.profile_image, u.role_id AS roleId, r.roleName
       FROM users u
       LEFT JOIN roles r ON u.role_id = r.id
       WHERE u.id = ? AND u.deleted_at IS NULL
       LIMIT 1`,
      [userId]
    );

    return res.json({
      success: true,
      message: "Profile updated successfully",
      user: updatedRows[0] || null,
    });
  } catch (error) {
    console.error("Update profile error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

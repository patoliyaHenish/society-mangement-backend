import pool from "../config/db.js";

const parsePositiveInt = (value) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
};

const resolveActiveSocietyContext = async (req) => {
  const userId = req.user?.userId ?? req.user?.id;
  if (!userId) {
    return { error: { status: 401, message: "Not authenticated" } };
  }

  const [userRows] = await pool.query(
    `SELECT u.id, u.society_id, u.status, r.roleName
     FROM users u
     LEFT JOIN roles r ON u.role_id = r.id
     WHERE u.id = ? AND u.deleted_at IS NULL
     LIMIT 1`,
    [userId]
  );

  if (userRows.length === 0) {
    return { error: { status: 401, message: "Authenticated user not found" } };
  }

  const user = userRows[0];
  const isSuperAdmin = user.roleName === "super_admin";
  const requestedSocietyId = parsePositiveInt(
    req.body?.society_id ?? req.query?.society_id
  );
  const targetSocietyId =
    isSuperAdmin && requestedSocietyId ? requestedSocietyId : user.society_id;

  if (!targetSocietyId) {
    if (isSuperAdmin) {
      return { societyId: null, isSuperAdmin: true };
    }
    return {
      error: {
        status: 403,
        message: "Forbidden: user is not associated with any society",
      },
    };
  }

  const [societyRows] = await pool.query(
    "SELECT id, status FROM societies WHERE id = ? AND deleted_at IS NULL LIMIT 1",
    [targetSocietyId]
  );

  if (societyRows.length === 0) {
    return { error: { status: 404, message: "Society not found" } };
  }

  if (societyRows[0].status !== "active") {
    return {
      error: { status: 403, message: "Forbidden: society is not active" },
    };
  }

  return { societyId: societyRows[0].id, isSuperAdmin };
};

export const getResidents = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, parseInt(req.query.limit, 10) || 10);
    const offset = (page - 1) * limit;

    const baseUnion = `
      SELECT
        CONCAT('owner-', po.id) AS row_key,
        r.id,
        r.society_id,
        s.name AS society_name,
        s.society_code,
        r.name,
        r.mobile,
        r.email,
        r.profile_image,
        r.residential_address,
        r.move_in_date,
        r.notes,
        r.status,
        r.created_at,
        r.updated_at,
        p.id AS property_id,
        p.property_number,
        p.property_type,
        p.structure_id,
        p.occupancy_status,
        IF(po.ownership_type = 'primary', 'primary_owner', 'co_owner') AS resident_type,
        po.ownership_type,
        po.ownership_percentage,
        NULL AS relationship,
        NULL AS tenancy_status,
        po.status AS relation_status
      FROM property_owners po
      INNER JOIN residents r ON po.resident_id = r.id
      INNER JOIN societies s ON r.society_id = s.id
      INNER JOIN properties p ON po.property_id = p.id

      UNION ALL

      SELECT
        CONCAT('tenant-', pt.id) AS row_key,
        r.id,
        r.society_id,
        s.name AS society_name,
        s.society_code,
        r.name,
        r.mobile,
        r.email,
        r.profile_image,
        r.residential_address,
        r.move_in_date,
        r.notes,
        r.status,
        r.created_at,
        r.updated_at,
        p.id AS property_id,
        p.property_number,
        p.property_type,
        p.structure_id,
        p.occupancy_status,
        'tenant' AS resident_type,
        NULL AS ownership_type,
        NULL AS ownership_percentage,
        NULL AS relationship,
        pt.status AS tenancy_status,
        pt.status AS relation_status
      FROM property_tenants pt
      INNER JOIN residents r ON pt.resident_id = r.id
      INNER JOIN societies s ON r.society_id = s.id
      INNER JOIN properties p ON pt.property_id = p.id

      UNION ALL

      SELECT
        CONCAT('family-', pfm.id) AS row_key,
        r.id,
        r.society_id,
        s.name AS society_name,
        s.society_code,
        r.name,
        r.mobile,
        r.email,
        r.profile_image,
        r.residential_address,
        r.move_in_date,
        r.notes,
        r.status,
        r.created_at,
        r.updated_at,
        p.id AS property_id,
        p.property_number,
        p.property_type,
        p.structure_id,
        p.occupancy_status,
        'family_member' AS resident_type,
        NULL AS ownership_type,
        NULL AS ownership_percentage,
        pfm.relationship,
        NULL AS tenancy_status,
        'active' AS relation_status
      FROM property_family_members pfm
      INNER JOIN residents r ON pfm.resident_id = r.id
      INNER JOIN societies s ON r.society_id = s.id
      INNER JOIN properties p ON pfm.property_id = p.id

      UNION ALL

      SELECT
        CONCAT('resident-', r.id) AS row_key,
        r.id,
        r.society_id,
        s.name AS society_name,
        s.society_code,
        r.name,
        r.mobile,
        r.email,
        r.profile_image,
        r.residential_address,
        r.move_in_date,
        r.notes,
        r.status,
        r.created_at,
        r.updated_at,
        NULL AS property_id,
        NULL AS property_number,
        NULL AS property_type,
        NULL AS structure_id,
        NULL AS occupancy_status,
        NULL AS resident_type,
        NULL AS ownership_type,
        NULL AS ownership_percentage,
        NULL AS relationship,
        NULL AS tenancy_status,
        NULL AS relation_status
      FROM residents r
      INNER JOIN societies s ON r.society_id = s.id
      WHERE NOT EXISTS (SELECT 1 FROM property_owners po WHERE po.resident_id = r.id)
        AND NOT EXISTS (SELECT 1 FROM property_tenants pt WHERE pt.resident_id = r.id)
        AND NOT EXISTS (SELECT 1 FROM property_family_members pfm WHERE pfm.resident_id = r.id)
    `;

    const conditions = [];
    const params = [];

    if (societyId) {
      conditions.push("t.society_id = ?");
      params.push(societyId);
    }

    if (req.query.resident_type && String(req.query.resident_type).trim()) {
      conditions.push("t.resident_type = ?");
      params.push(String(req.query.resident_type).trim());
    }

    if (req.query.property_type && String(req.query.property_type).trim()) {
      conditions.push("t.property_type = ?");
      params.push(String(req.query.property_type).trim());
    }

    if (req.query.property_number && String(req.query.property_number).trim()) {
      conditions.push("t.property_number LIKE ?");
      params.push(`%${String(req.query.property_number).trim()}%`);
    }

    if (req.query.structure_id && parsePositiveInt(req.query.structure_id)) {
      conditions.push("t.structure_id = ?");
      params.push(parsePositiveInt(req.query.structure_id));
    }

    if (req.query.status && String(req.query.status).trim()) {
      conditions.push("t.status = ?");
      params.push(String(req.query.status).trim());
    }

    if (req.query.occupancy_status && String(req.query.occupancy_status).trim()) {
      conditions.push("t.occupancy_status = ?");
      params.push(String(req.query.occupancy_status).trim());
    }

    if (req.query.ownership_type && String(req.query.ownership_type).trim()) {
      conditions.push("t.ownership_type = ?");
      params.push(String(req.query.ownership_type).trim());
    }

    if (req.query.tenancy_status && String(req.query.tenancy_status).trim()) {
      conditions.push("t.tenancy_status = ?");
      params.push(String(req.query.tenancy_status).trim());
    }

    if (req.query.search && String(req.query.search).trim()) {
      const q = `%${String(req.query.search).trim()}%`;
      conditions.push(
        "(t.name LIKE ? OR t.mobile LIKE ? OR t.email LIKE ? OR t.property_number LIKE ?)"
      );
      params.push(q, q, q, q);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total FROM (${baseUnion}) AS t ${whereClause}`,
      params
    );
    const total = countRows[0]?.total || 0;

    const [rows] = await pool.query(
      `SELECT * FROM (${baseUnion}) AS t
       ${whereClause}
       ORDER BY t.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return res.json({
      success: true,
      data: rows,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    console.error("Get residents error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const getPropertyResidentsOptions = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const propertyId = parsePositiveInt(req.params.propertyId);
    if (!propertyId) {
      return res.status(400).json({
        success: false,
        message: "Invalid property ID",
      });
    }

    const [rows] = await pool.query(
      `SELECT DISTINCT r.id, r.name, r.mobile
       FROM residents r
       WHERE r.id IN (
         SELECT resident_id FROM property_owners WHERE property_id = ? AND status = 'active'
         UNION
         SELECT resident_id FROM property_tenants WHERE property_id = ? AND status = 'active'
       )
       ORDER BY r.name ASC`,
      [propertyId, propertyId]
    );

    return res.json({
      success: true,
      data: rows,
    });
  } catch (error) {
    console.error("Get property residents options error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const getResidentById = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const residentId = parsePositiveInt(req.params.id);
    if (!residentId) {
      return res.status(400).json({
        success: false,
        message: "Invalid resident ID",
      });
    }

    const { societyId, isSuperAdmin } = ctx;
    const [rows] =
      isSuperAdmin && !societyId
        ? await pool.query("SELECT * FROM residents WHERE id = ? LIMIT 1", [
            residentId,
          ])
        : await pool.query(
            "SELECT * FROM residents WHERE id = ? AND society_id = ? LIMIT 1",
            [residentId, societyId]
          );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Resident not found",
      });
    }

    return res.json({
      success: true,
      data: rows[0],
    });
  } catch (error) {
    console.error("Get resident by ID error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const createResident = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    if (!societyId) {
      return res.status(400).json({
        success: false,
        message: "Society is required",
      });
    }

    const {
      existing_resident_id = null,
      name,
      mobile,
      email = null,
      profile_image = null,
      residential_address = null,
      move_in_date = null,
      notes = null,
      status = "active",
      property_id = null,
      resident_type = null,
      ownership_percentage = 100,
      start_date = null,
      end_date = null,
      monthly_rent = null,
      agreement_file = null,
      relationship = "other",
      related_to_resident_id = null,
    } = req.body;

    await conn.beginTransaction();

    let residentId = parsePositiveInt(existing_resident_id);
    if (!residentId) {
      if (!name || !String(name).trim() || !mobile || !String(mobile).trim()) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: "Name and mobile are required",
        });
      }

      const [dupRows] = await conn.query(
        "SELECT id FROM residents WHERE society_id = ? AND mobile = ? LIMIT 1",
        [societyId, String(mobile).trim()]
      );
      if (dupRows.length > 0) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          message:
            "A resident with this mobile number already exists in this society",
        });
      }

      const [result] = await conn.query(
        `INSERT INTO residents (society_id, name, mobile, email, profile_image, residential_address, move_in_date, notes, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          societyId,
          String(name).trim(),
          String(mobile).trim(),
          email ? String(email).trim() : null,
          profile_image ? String(profile_image).trim() : null,
          residential_address ? String(residential_address).trim() : null,
          move_in_date || null,
          notes ? String(notes).trim() : null,
          status === "inactive" ? "inactive" : "active",
        ]
      );
      residentId = result.insertId;
    }

    const propId = parsePositiveInt(property_id);
    if (propId && resident_type) {
      if (resident_type === "primary_owner" || resident_type === "co_owner") {
        const ownershipType =
          resident_type === "primary_owner" ? "primary" : "co_owner";
        const pct = Number(ownership_percentage ?? 100);
        if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
          await conn.rollback();
          return res.status(400).json({
            success: false,
            message: "Ownership share must be between 0 and 100",
          });
        }

        const [activeOwners] = await conn.query(
          `SELECT id, resident_id, ownership_type, ownership_percentage
           FROM property_owners
           WHERE society_id = ? AND property_id = ? AND status = 'active'`,
          [societyId, propId]
        );

        if (activeOwners.some((o) => o.resident_id === residentId)) {
          await conn.rollback();
          return res.status(409).json({
            success: false,
            message:
              "This resident is already an active owner of this property",
          });
        }

        if (
          ownershipType === "primary" &&
          activeOwners.some((o) => o.ownership_type === "primary")
        ) {
          await conn.rollback();
          return res.status(409).json({
            success: false,
            message: "This property already has an active primary owner",
          });
        }

        const currentPct = activeOwners.reduce(
          (sum, o) => sum + Number(o.ownership_percentage || 0),
          0
        );
        if (currentPct + pct > 100) {
          await conn.rollback();
          return res.status(400).json({
            success: false,
            message: `Total active ownership share cannot exceed 100% (current: ${currentPct}%)`,
          });
        }

        await conn.query(
          `INSERT INTO property_owners
           (society_id, property_id, resident_id, ownership_type, ownership_percentage, start_date, status)
           VALUES (?, ?, ?, ?, ?, ?, 'active')`,
          [
            societyId,
            propId,
            residentId,
            ownershipType,
            pct,
            start_date || new Date().toISOString().split("T")[0],
          ]
        );
      } else if (resident_type === "tenant") {
        const [activeTenants] = await conn.query(
          `SELECT id FROM property_tenants
           WHERE society_id = ? AND property_id = ? AND status = 'active' LIMIT 1`,
          [societyId, propId]
        );
        if (activeTenants.length > 0) {
          await conn.rollback();
          return res.status(409).json({
            success: false,
            message: "This property already has an active tenancy",
          });
        }

        await conn.query(
          `INSERT INTO property_tenants
           (society_id, property_id, resident_id, start_date, end_date, agreement_file, monthly_rent, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
          [
            societyId,
            propId,
            residentId,
            start_date || new Date().toISOString().split("T")[0],
            end_date || null,
            agreement_file || null,
            monthly_rent || null,
          ]
        );
      } else if (resident_type === "family_member") {
        const relatedId = parsePositiveInt(related_to_resident_id);
        if (!relatedId) {
          await conn.rollback();
          return res.status(400).json({
            success: false,
            message: "Related To resident is required for family members",
          });
        }
        const normalizedRel =
          relationship === "husband" || relationship === "wife"
            ? "spouse"
            : relationship || "other";

        await conn.query(
          `INSERT INTO property_family_members
           (society_id, property_id, resident_id, related_to_resident_id, relationship)
           VALUES (?, ?, ?, ?, ?)`,
          [societyId, propId, residentId, relatedId, normalizedRel]
        );
      }
    }

    await conn.commit();

    const [created] = await pool.query(
      "SELECT * FROM residents WHERE id = ? LIMIT 1",
      [residentId]
    );

    return res.status(201).json({
      success: true,
      message: "Resident saved successfully",
      data: created[0],
    });
  } catch (error) {
    await conn.rollback();
    console.error("Create resident error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  } finally {
    conn.release();
  }
};

export const updateResident = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const residentId = parsePositiveInt(req.params.id);
    if (!residentId) {
      return res.status(400).json({
        success: false,
        message: "Invalid resident ID",
      });
    }

    const { societyId, isSuperAdmin } = ctx;
    const [existingRows] =
      isSuperAdmin && !societyId
        ? await pool.query("SELECT * FROM residents WHERE id = ? LIMIT 1", [
            residentId,
          ])
        : await pool.query(
            "SELECT * FROM residents WHERE id = ? AND society_id = ? LIMIT 1",
            [residentId, societyId]
          );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Resident not found",
      });
    }

    const existing = existingRows[0];
    const nextName =
      req.body.name !== undefined ? String(req.body.name).trim() : existing.name;
    const nextMobile =
      req.body.mobile !== undefined
        ? String(req.body.mobile).trim()
        : existing.mobile;
    const nextEmail =
      req.body.email !== undefined
        ? req.body.email
          ? String(req.body.email).trim()
          : null
        : existing.email;
    const nextProfileImage =
      req.body.profile_image !== undefined
        ? req.body.profile_image
          ? String(req.body.profile_image).trim()
          : null
        : existing.profile_image;
    const nextAddress =
      req.body.residential_address !== undefined
        ? req.body.residential_address
          ? String(req.body.residential_address).trim()
          : null
        : existing.residential_address;
    const nextMoveIn =
      req.body.move_in_date !== undefined
        ? req.body.move_in_date || null
        : existing.move_in_date;
    const nextNotes =
      req.body.notes !== undefined
        ? req.body.notes
          ? String(req.body.notes).trim()
          : null
        : existing.notes;

    if (nextMobile !== existing.mobile) {
      const [dupRows] = await pool.query(
        "SELECT id FROM residents WHERE society_id = ? AND mobile = ? AND id != ? LIMIT 1",
        [existing.society_id, nextMobile, residentId]
      );
      if (dupRows.length > 0) {
        return res.status(409).json({
          success: false,
          message:
            "A resident with this mobile number already exists in this society",
        });
      }
    }

    await pool.query(
      `UPDATE residents
       SET name = ?, mobile = ?, email = ?, profile_image = ?, residential_address = ?, move_in_date = ?, notes = ?
       WHERE id = ? AND society_id = ?`,
      [
        nextName,
        nextMobile,
        nextEmail,
        nextProfileImage,
        nextAddress,
        nextMoveIn,
        nextNotes,
        residentId,
        existing.society_id,
      ]
    );

    const [updated] = await pool.query(
      "SELECT * FROM residents WHERE id = ? LIMIT 1",
      [residentId]
    );

    return res.json({
      success: true,
      message: "Resident updated successfully",
      data: updated[0],
    });
  } catch (error) {
    console.error("Update resident error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const updateResidentStatus = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const residentId = parsePositiveInt(req.params.id);
    if (!residentId) {
      return res.status(400).json({
        success: false,
        message: "Invalid resident ID",
      });
    }

    const { status } = req.body;
    if (!["active", "inactive"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be active or inactive",
      });
    }

    const { societyId, isSuperAdmin } = ctx;
    const [existingRows] =
      isSuperAdmin && !societyId
        ? await pool.query("SELECT * FROM residents WHERE id = ? LIMIT 1", [
            residentId,
          ])
        : await pool.query(
            "SELECT * FROM residents WHERE id = ? AND society_id = ? LIMIT 1",
            [residentId, societyId]
          );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Resident not found",
      });
    }

    await pool.query("UPDATE residents SET status = ? WHERE id = ?", [
      status,
      residentId,
    ]);

    const [updated] = await pool.query(
      "SELECT * FROM residents WHERE id = ? LIMIT 1",
      [residentId]
    );

    return res.json({
      success: true,
      message: "Resident status updated successfully",
      data: updated[0],
    });
  } catch (error) {
    console.error("Update resident status error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const assignPropertyOwner = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    const {
      property_id,
      resident_id,
      ownership_type = "primary",
      ownership_percentage = 100,
      start_date,
    } = req.body;

    const propId = parsePositiveInt(property_id);
    const resId = parsePositiveInt(resident_id);
    if (!societyId || !propId || !resId || !start_date) {
      return res.status(400).json({
        success: false,
        message: "property_id, resident_id, and start_date are required",
      });
    }

    const pct = Number(ownership_percentage);
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
      return res.status(400).json({
        success: false,
        message: "Ownership percentage must be between 0 and 100",
      });
    }

    const [activeOwners] = await pool.query(
      `SELECT id, resident_id, ownership_type, ownership_percentage
       FROM property_owners
       WHERE society_id = ? AND property_id = ? AND status = 'active'`,
      [societyId, propId]
    );

    if (activeOwners.some((o) => o.resident_id === resId)) {
      return res.status(409).json({
        success: false,
        message: "This resident is already an active owner of this property",
      });
    }

    if (
      ownership_type === "primary" &&
      activeOwners.some((o) => o.ownership_type === "primary")
    ) {
      return res.status(409).json({
        success: false,
        message: "This property already has an active primary owner",
      });
    }

    const currentTotalPct = activeOwners.reduce(
      (sum, o) => sum + Number(o.ownership_percentage || 0),
      0
    );
    if (currentTotalPct + pct > 100) {
      return res.status(400).json({
        success: false,
        message: `Total active ownership percentage cannot exceed 100% (current: ${currentTotalPct}%)`,
      });
    }

    const [result] = await pool.query(
      `INSERT INTO property_owners
       (society_id, property_id, resident_id, ownership_type, ownership_percentage, start_date, status)
       VALUES (?, ?, ?, ?, ?, ?, 'active')`,
      [societyId, propId, resId, ownership_type, pct, start_date]
    );

    const [created] = await pool.query(
      "SELECT * FROM property_owners WHERE id = ? LIMIT 1",
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: "Property owner assigned successfully",
      data: created[0],
    });
  } catch (error) {
    console.error("Assign property owner error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const assignPropertyTenant = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    const {
      property_id,
      resident_id,
      start_date,
      agreement_file = null,
      security_deposit = null,
      monthly_rent = null,
    } = req.body;

    const propId = parsePositiveInt(property_id);
    const resId = parsePositiveInt(resident_id);
    if (!societyId || !propId || !resId || !start_date) {
      return res.status(400).json({
        success: false,
        message:
          "society_id, property_id, resident_id, and start_date are required",
      });
    }

    const [activeTenants] = await pool.query(
      `SELECT id FROM property_tenants
       WHERE society_id = ? AND property_id = ? AND status = 'active' LIMIT 1`,
      [societyId, propId]
    );
    if (activeTenants.length > 0) {
      return res.status(409).json({
        success: false,
        message: "This property already has an active tenancy",
      });
    }

    const [result] = await pool.query(
      `INSERT INTO property_tenants
       (society_id, property_id, resident_id, start_date, agreement_file, security_deposit, monthly_rent, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
      [
        societyId,
        propId,
        resId,
        start_date,
        agreement_file,
        security_deposit,
        monthly_rent,
      ]
    );

    const [created] = await pool.query(
      "SELECT * FROM property_tenants WHERE id = ? LIMIT 1",
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: "Property tenant assigned successfully",
      data: created[0],
    });
  } catch (error) {
    console.error("Assign property tenant error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const addPropertyFamilyMember = async (req, res) => {
  try {
    const ctx = await resolveActiveSocietyContext(req);
    if (ctx.error) {
      return res.status(ctx.error.status).json({
        success: false,
        message: ctx.error.message,
      });
    }

    const { societyId } = ctx;
    const {
      property_id,
      resident_id,
      related_to_resident_id,
      relationship = "other",
    } = req.body;

    const propId = parsePositiveInt(property_id);
    const resId = parsePositiveInt(resident_id);
    const relatedId = parsePositiveInt(related_to_resident_id);
    if (!societyId || !propId || !resId || !relatedId) {
      return res.status(400).json({
        success: false,
        message:
          "society_id, property_id, resident_id, and related_to_resident_id are required",
      });
    }

    const [result] = await pool.query(
      `INSERT INTO property_family_members
       (society_id, property_id, resident_id, related_to_resident_id, relationship)
       VALUES (?, ?, ?, ?, ?)`,
      [societyId, propId, resId, relatedId, relationship]
    );

    const [created] = await pool.query(
      "SELECT * FROM property_family_members WHERE id = ? LIMIT 1",
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: "Family member added successfully",
      data: created[0],
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "This family member association already exists",
      });
    }
    console.error("Add family member error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

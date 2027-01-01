import crypto from "crypto";

/**
 * Generates a random code in the format: SRID-XXXX-XXXX (uppercase hex)
 */
export const formatRandomCode = (prefix = "SRID") => {
  const part1 = crypto.randomBytes(2).toString("hex").toUpperCase();
  const part2 = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `${prefix}-${part1}-${part2}`;
};

/**
 * Generates a unique resident_code that does not already exist in `residents`.
 * Accepts a mysql2 pool or transaction connection.
 */
export const generateUniqueResidentCode = async (db, prefix = "SRID", maxAttempts = 20) => {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const code = formatRandomCode(prefix);
    const [rows] = await db.query(
      "SELECT 1 FROM residents WHERE resident_code = ? LIMIT 1",
      [code]
    );
    if (rows.length === 0) {
      return code;
    }
  }
  throw new Error("Failed to generate a unique resident_code after maximum attempts");
};

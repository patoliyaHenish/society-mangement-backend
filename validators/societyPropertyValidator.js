import * as yup from "yup";

export const PROPERTY_TYPES = [
  "flat",
  "row_house",
  "bungalow",
  "shop",
  "office",
  "other",
];
export const AREA_UNITS = ["sq_ft", "sq_m"];
export const PROPERTY_STATUSES = ["active", "on_hold", "inactive"];
export const BHK_TYPES = [
  "1 RK",
  "1 BHK",
  "2 BHK",
  "3 BHK",
  "4 BHK",
  "5 BHK",
  "6 BHK",
  "Other",
];
export const BHK_ELIGIBLE_PROPERTY_TYPES = ["flat", "row_house", "bungalow"];
export const INDIVIDUAL_FLOOR_PROPERTY_TYPES = ["row_house", "bungalow"];

const optionalPositiveInt = yup
  .number()
  .transform((value, originalValue) => {
    if (originalValue === "" || originalValue === null || originalValue === undefined) {
      return undefined;
    }
    return Number(originalValue);
  })
  .integer("Must be an integer")
  .positive("Must be a positive integer");

const nullablePositiveInt = yup
  .number()
  .transform((value, originalValue) => {
    if (originalValue === "" || originalValue === null || originalValue === undefined) {
      return null;
    }
    return Number(originalValue);
  })
  .nullable()
  .integer("Must be an integer")
  .positive("Must be a positive integer");

const nullablePositiveNumber = yup
  .number()
  .transform((value, originalValue) => {
    if (originalValue === "" || originalValue === null || originalValue === undefined) {
      return null;
    }
    return Number(originalValue);
  })
  .nullable()
  .moreThan(0, "Area must be a positive number");

const floorItemSchema = yup.object({
  id: optionalPositiveInt,
  floor_name: yup
    .string()
    .trim()
    .min(1, "Floor name is required")
    .max(100, "Floor name must not exceed 100 characters")
    .required("Floor name is required"),
  floor_number: yup
    .number()
    .transform((value, originalValue) => {
      if (originalValue === "" || originalValue === null || originalValue === undefined) {
        return null;
      }
      return Number(originalValue);
    })
    .nullable()
    .integer("Floor number must be an integer")
    .default(null),
  display_order: yup
    .number()
    .transform((value, originalValue) => {
      if (originalValue === "" || originalValue === null || originalValue === undefined) {
        return 0;
      }
      return Number(originalValue);
    })
    .integer("Display order must be an integer")
    .min(0, "Display order must be 0 or greater")
    .default(0),
  status: yup
    .string()
    .oneOf(["active", "inactive"], "Floor status must be active or inactive")
    .default("active"),
});

const floorsArraySchema = yup
  .array()
  .of(floorItemSchema)
  .test(
    "unique-floor-names",
    "Duplicate floor names are not allowed within the same property",
    (floors) => {
      if (!Array.isArray(floors) || floors.length === 0) return true;
      const seen = new Set();
      for (const f of floors) {
        const key = String(f?.floor_name || "").trim().toLowerCase();
        if (!key) continue;
        if (seen.has(key)) return false;
        seen.add(key);
      }
      return true;
    }
  )
  .test(
    "unique-floor-numbers",
    "Duplicate floor numbers are not allowed within the same property",
    (floors) => {
      if (!Array.isArray(floors) || floors.length === 0) return true;
      const seen = new Set();
      for (const f of floors) {
        if (f?.floor_number === null || f?.floor_number === undefined || f?.floor_number === "") continue;
        const num = Number(f.floor_number);
        if (!Number.isInteger(num)) continue;
        if (seen.has(num)) return false;
        seen.add(num);
      }
      return true;
    }
  );

export const createSocietyPropertySchema = yup.object({
  society_id: optionalPositiveInt,
  structure_id: nullablePositiveInt.default(null),
  property_number: yup
    .string()
    .trim()
    .min(1, "Property number is required")
    .max(50, "Property number must not exceed 50 characters")
    .required("Property number is required"),
  property_type: yup
    .string()
    .oneOf(
      PROPERTY_TYPES,
      `Property type must be one of: ${PROPERTY_TYPES.join(", ")}`
    )
    .required("Property type is required"),
  bhk_type: yup
    .string()
    .transform((value, originalValue) => {
      if (
        originalValue === "" ||
        originalValue === null ||
        originalValue === undefined ||
        String(originalValue).trim().toLowerCase() === "none"
      ) {
        return null;
      }
      return String(originalValue).trim();
    })
    .nullable()
    .oneOf([...BHK_TYPES, null], `BHK type must be one of: ${BHK_TYPES.join(", ")}`)
    .default(null),
  floors: floorsArraySchema.default([]),
  area: yup.string().trim().max(100, "Area must be at most 100 characters").nullable().default(null),
  area_unit: yup
    .string()
    .oneOf(AREA_UNITS, `Area unit must be one of: ${AREA_UNITS.join(", ")}`)
    .default("sq_ft"),
  property_status: yup
    .string()
    .oneOf(
      PROPERTY_STATUSES,
      `Property status must be one of: ${PROPERTY_STATUSES.join(", ")}`
    )
    .default("active"),
  hold_reason: yup
    .string()
    .trim()
    .nullable()
    .when("property_status", {
      is: "on_hold",
      then: (schema) =>
        schema.required("Hold reason is required when property status is on_hold"),
      otherwise: (schema) => schema.nullable(),
    }),
  notes: yup.string().trim().nullable().default(null),
});

export const updateSocietyPropertySchema = yup.object({
  society_id: optionalPositiveInt,
  structure_id: nullablePositiveInt,
  property_number: yup
    .string()
    .trim()
    .min(1, "Property number cannot be empty")
    .max(50, "Property number must not exceed 50 characters"),
  property_type: yup
    .string()
    .oneOf(
      PROPERTY_TYPES,
      `Property type must be one of: ${PROPERTY_TYPES.join(", ")}`
    ),
  bhk_type: yup
    .string()
    .transform((value, originalValue) => {
      if (
        originalValue === "" ||
        originalValue === null ||
        originalValue === undefined ||
        String(originalValue).trim().toLowerCase() === "none"
      ) {
        return null;
      }
      return String(originalValue).trim();
    })
    .nullable()
    .oneOf([...BHK_TYPES, null], `BHK type must be one of: ${BHK_TYPES.join(", ")}`),
  floors: floorsArraySchema,
  area: yup.string().trim().max(100, "Area must be at most 100 characters").nullable(),
  area_unit: yup
    .string()
    .oneOf(AREA_UNITS, `Area unit must be one of: ${AREA_UNITS.join(", ")}`),
  property_status: yup
    .string()
    .oneOf(
      PROPERTY_STATUSES,
      `Property status must be one of: ${PROPERTY_STATUSES.join(", ")}`
    ),
  hold_reason: yup
    .string()
    .trim()
    .nullable()
    .when("property_status", {
      is: "on_hold",
      then: (schema) =>
        schema.required("Hold reason is required when property status is on_hold"),
      otherwise: (schema) => schema.nullable(),
    }),
  notes: yup.string().trim().nullable(),
});

export const updateSocietyPropertyStatusSchema = yup.object({
  property_status: yup
    .string()
    .oneOf(
      PROPERTY_STATUSES,
      `Property status must be one of: ${PROPERTY_STATUSES.join(", ")}`
    )
    .required("Property status is required"),
  hold_reason: yup
    .string()
    .trim()
    .nullable()
    .when("property_status", {
      is: "on_hold",
      then: (schema) =>
        schema.required("Hold reason is required when property status is on_hold"),
      otherwise: (schema) => schema.nullable(),
    }),
});

import * as yup from "yup";

export const STRUCTURE_TYPES = ["colony", "street", "block", "wing", "floor"];
export const STRUCTURE_STATUSES = ["active", "inactive"];

const nullableParentId = yup
  .number()
  .transform((value, originalValue) => {
    if (originalValue === "" || originalValue === null || originalValue === undefined) {
      return null;
    }
    return Number(originalValue);
  })
  .nullable()
  .integer("Parent ID must be an integer")
  .positive("Parent ID must be a positive integer");

export const createSocietyStructureSchema = yup.object({
  society_id: yup
    .number()
    .transform((value, originalValue) => {
      if (originalValue === "" || originalValue === null || originalValue === undefined) {
        return undefined;
      }
      return Number(originalValue);
    })
    .integer("Society ID must be an integer")
    .positive("Society ID must be a positive integer"),
  name: yup
    .string()
    .trim()
    .min(1, "Structure name is required")
    .max(150, "Structure name must not exceed 150 characters")
    .required("Structure name is required"),
  structure_type: yup
    .string()
    .oneOf(
      STRUCTURE_TYPES,
      `Structure type must be one of: ${STRUCTURE_TYPES.join(", ")}`
    )
    .required("Structure type is required"),
  parent_id: nullableParentId.default(null),
  display_order: yup
    .number()
    .typeError("Display order must be a number")
    .integer("Display order must be an integer")
    .min(0, "Display order must be a non-negative integer")
    .default(0),
  status: yup
    .string()
    .oneOf(
      STRUCTURE_STATUSES,
      `Status must be one of: ${STRUCTURE_STATUSES.join(", ")}`
    )
    .default("active"),
});

export const updateSocietyStructureSchema = yup.object({
  society_id: yup
    .number()
    .transform((value, originalValue) => {
      if (originalValue === "" || originalValue === null || originalValue === undefined) {
        return undefined;
      }
      return Number(originalValue);
    })
    .integer("Society ID must be an integer")
    .positive("Society ID must be a positive integer"),
  name: yup
    .string()
    .trim()
    .min(1, "Structure name cannot be empty")
    .max(150, "Structure name must not exceed 150 characters"),
  structure_type: yup
    .string()
    .oneOf(
      STRUCTURE_TYPES,
      `Structure type must be one of: ${STRUCTURE_TYPES.join(", ")}`
    ),
  parent_id: nullableParentId,
  display_order: yup
    .number()
    .typeError("Display order must be a number")
    .integer("Display order must be an integer")
    .min(0, "Display order must be a non-negative integer"),
  status: yup
    .string()
    .oneOf(
      STRUCTURE_STATUSES,
      `Status must be one of: ${STRUCTURE_STATUSES.join(", ")}`
    ),
});

export const updateSocietyStructureStatusSchema = yup.object({
  status: yup
    .string()
    .oneOf(
      STRUCTURE_STATUSES,
      `Status must be one of: ${STRUCTURE_STATUSES.join(", ")}`
    )
    .required("Status is required"),
});

export const reorderSocietyStructuresSchema = yup.object({
  structures: yup
    .array()
    .of(
      yup.object({
        id: yup
          .number()
          .typeError("Structure ID must be a number")
          .integer("Structure ID must be an integer")
          .positive("Structure ID must be a positive integer")
          .required("Structure ID is required"),
        display_order: yup
          .number()
          .typeError("Display order must be a number")
          .integer("Display order must be an integer")
          .min(0, "Display order must be a non-negative integer")
          .required("Display order is required"),
      })
    )
    .min(1, "At least one structure is required for reordering")
    .required("Structures array is required"),
});

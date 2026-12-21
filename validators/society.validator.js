import * as yup from "yup";

export const createSocietySchema = yup.object({
  society_code: yup.string().trim().required("Society code is required"),
  name: yup.string().trim().required("Society name is required"),
  slug: yup
    .string()
    .trim()
    .matches(
      /^[a-z0-9-]+$/,
      "Slug can only contain lowercase letters, numbers, and hyphens"
    )
    .required("Slug is required"),
  society_type: yup
    .string()
    .oneOf([
      "residential",
      "commercial",
      "mixed",
      "apartment",
      "row_house_society",
      "cooperative_housing_society",
      "residential_township",
      "other",
    ])
    .default("residential"),
  contact_person: yup
    .string()
    .trim()
    .required("Contact person name is required"),
  contact_mobile: yup
    .string()
    .trim()
    .matches(/^\d{10,15}$/, "Contact mobile must be 10 to 15 digits")
    .required("Contact mobile is required"),
  contact_email: yup.string().trim().email("Invalid email").nullable(),
  address: yup.string().trim().required("Address is required"),
  state: yup.string().trim().required("State is required"),
  city: yup.string().trim().required("City is required"),
  pincode: yup.string().trim().nullable(),
  status: yup
    .string()
    .oneOf(["active", "inactive", "suspended"])
    .default("active"),
});

export const updateSocietySchema = yup.object({
  society_code: yup.string().trim().min(1, "Society code cannot be empty"),
  name: yup.string().trim().min(1, "Society name cannot be empty"),
  slug: yup
    .string()
    .trim()
    .matches(
      /^[a-z0-9-]+$/,
      "Slug can only contain lowercase letters, numbers, and hyphens"
    ),
  society_type: yup
    .string()
    .oneOf([
      "residential",
      "commercial",
      "mixed",
      "apartment",
      "row_house_society",
      "cooperative_housing_society",
      "residential_township",
      "other",
    ]),
  contact_person: yup
    .string()
    .trim()
    .min(1, "Contact person name cannot be empty"),
  contact_mobile: yup
    .string()
    .trim()
    .matches(/^\d{10,15}$/, "Contact mobile must be 10 to 15 digits"),
  contact_email: yup.string().trim().email("Invalid email").nullable(),
  address: yup.string().trim().min(1, "Address cannot be empty"),
  state: yup.string().trim().min(1, "State cannot be empty"),
  city: yup.string().trim().min(1, "City cannot be empty"),
  pincode: yup.string().trim().nullable(),
  status: yup.string().oneOf(["active", "inactive", "suspended"]),
});

export const validateCreateSociety = (body) => {
  const errors = {};

  if (!body.society_code?.trim()) {
    errors.society_code = "Society code is required";
  }
  if (!body.name?.trim()) {
    errors.name = "Society name is required";
  }
  if (!body.slug?.trim()) {
    errors.slug = "Slug is required";
  } else if (!/^[a-z0-9-]+$/.test(body.slug.trim())) {
    errors.slug = "Slug can only contain lowercase letters, numbers, and hyphens";
  }
  if (!body.contact_person?.trim()) {
    errors.contact_person = "Contact person name is required";
  }
  if (!body.contact_mobile?.trim()) {
    errors.contact_mobile = "Contact mobile is required";
  } else if (!/^\d{10,15}$/.test(body.contact_mobile.trim())) {
    errors.contact_mobile = "Contact mobile must be 10 to 15 digits";
  }
  if (!body.address?.trim()) {
    errors.address = "Address is required";
  }
  if (!body.state?.trim()) {
    errors.state = "State is required";
  }
  if (!body.city?.trim()) {
    errors.city = "City is required";
  }

  return errors;
};

export const validateUpdateSociety = (body) => {
  const errors = {};

  if (body.society_code !== undefined && !body.society_code.trim()) {
    errors.society_code = "Society code cannot be empty";
  }
  if (body.name !== undefined && !body.name.trim()) {
    errors.name = "Society name cannot be empty";
  }
  if (body.slug !== undefined) {
    if (!body.slug.trim()) {
      errors.slug = "Slug cannot be empty";
    } else if (!/^[a-z0-9-]+$/.test(body.slug.trim())) {
      errors.slug = "Slug can only contain lowercase letters, numbers, and hyphens";
    }
  }
  if (body.contact_person !== undefined && !body.contact_person.trim()) {
    errors.contact_person = "Contact person name cannot be empty";
  }
  if (body.contact_mobile !== undefined) {
    if (!body.contact_mobile.trim()) {
      errors.contact_mobile = "Contact mobile cannot be empty";
    } else if (!/^\d{10,15}$/.test(body.contact_mobile.trim())) {
      errors.contact_mobile = "Contact mobile must be 10 to 15 digits";
    }
  }
  if (body.address !== undefined && !body.address.trim()) {
    errors.address = "Address cannot be empty";
  }
  if (body.state !== undefined && !body.state.trim()) {
    errors.state = "State cannot be empty";
  }
  if (body.city !== undefined && !body.city.trim()) {
    errors.city = "City cannot be empty";
  }

  return errors;
};

-- Insert 'super_admin' role if it doesn't exist
INSERT INTO roles (roleName)
SELECT 'super_admin' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE roleName = 'super_admin');

-- Insert 'resident_owner' role if it doesn't exist
INSERT INTO roles (roleName)
SELECT 'resident_owner' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE roleName = 'resident_owner');

-- Insert the super_admin user (linking to the 'super_admin' role)
INSERT INTO users (name, email, password, role_id)
SELECT 'Admin User', 'gullyquiz4@gmail.com', '$2b$10$vQLVxjCjONPk/B4dOv7UAO5ms7/rDJteYrdkLgmwAFVLkSUVmetVW', (SELECT id FROM roles WHERE roleName = 'super_admin')
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = 'gullyquiz4@gmail.com');

-- Insert society, user & society structure permissions
INSERT INTO permissions (permissionName, description) VALUES
  ('societies.view', 'View societies'),
  ('societies.create', 'Create societies'),
  ('societies.update', 'Update societies'),
  ('societies.delete', 'Delete societies'),
  ('societies.create_admin', 'Create society admin'),
  ('societies.update_admin', 'Update society admin'),
  ('permissions.view', 'View permissions'),
  ('society_structure.view', 'View society structures and their details'),
  ('society_structure.create', 'Create new society structures'),
  ('society_structure.update', 'Update existing society structures'),
  ('society_structure.change_status', 'Activate or deactivate society structures'),
  ('society_structure.reorder', 'Change the display order of society structures'),
  ('society_structure.delete', 'Delete society structures'),
  ('society_property.view', 'View society properties'),
  ('society_property.create', 'Create society properties'),
  ('society_property.update', 'Update society properties'),
  ('society_property.change_status', 'Change society property status'),
  ('society_property.change_occupancy', 'Change society property occupancy status'),
  ('society_property.delete', 'Delete society properties'),
  ('resident.view', 'View society residents'),
  ('resident.create', 'Create society residents'),
  ('resident.update', 'Update resident details'),
  ('resident.change_status', 'Activate or deactivate residents'),
  ('property_owner.manage', 'Manage property owners and co-owners'),
  ('property_tenant.manage', 'Manage property tenants and tenancy records'),
  ('property_family_member.manage', 'Manage property family members')
ON DUPLICATE KEY UPDATE
  description = VALUES(description);


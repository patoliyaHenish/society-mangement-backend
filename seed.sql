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
  ('society_property.delete', 'Delete society properties'),
  ('resident.view', 'View society residents'),
  ('resident.create', 'Create society residents'),
  ('resident.update', 'Update resident details'),
  ('resident.change_status', 'Activate or deactivate residents'),
  ('resident.import', 'Import residents from Excel'),
  ('resident.export', 'Export residents to Excel or PDF'),
  ('property_owner.manage', 'Manage property owners and co-owners'),
  ('property_tenant.manage', 'Manage property tenants and tenancy records'),
  ('property_family_member.manage', 'Manage property family members'),
  ('property_relationship.manage', 'Manage property relationships'),
  ('property_ownership.transfer', 'Transfer property ownership'),
  ('property_tenant.renew', 'Renew property tenancy'),
  ('property_tenant.terminate', 'Terminate property tenancy'),
  ('resident.history.view', 'View resident activity and history'),
  ('resident.delete', 'Permanently delete society residents'),
  ('ownership.view', 'View property ownership records'),
  ('ownership.create', 'Assign property ownership'),
  ('ownership.update', 'Update property ownership'),
  ('ownership.change_status', 'Change property ownership status'),
  ('ownership.view_history', 'View property ownership status and ownership history'),
  ('ownership.transfer', 'Transfer property ownership'),
  ('ownership.end', 'End property ownership'),
  ('ownership.delete', 'Delete property ownership records'),
  ('tenant.view', 'View property tenant records'),
  ('tenant.create', 'Assign property tenant'),
  ('tenant.update', 'Update property tenant'),
  ('tenant.renew', 'Renew property tenancy'),
  ('tenant.terminate', 'Terminate or complete property tenancy'),
  ('tenant.change_status', 'Change property tenancy status'),
  ('family_member.view', 'View property family members'),
  ('family_member.create', 'Add property family member'),
  ('family_member.update', 'Update property family member'),
  ('family_member.change_status', 'Change family member status'),
  ('activity_history.view', 'View resident and property activity history'),
  ('societies.restore', 'Restore deleted societies'),
  ('societies.permanent_delete', 'Permanently delete societies'),
  ('society_structure.restore', 'Restore deleted society structures'),
  ('society_structure.permanent_delete', 'Permanently delete society structures'),
  ('society_property.restore', 'Restore deleted properties'),
  ('society_property.permanent_delete', 'Permanently delete properties'),
  ('resident.restore', 'Restore deleted residents'),
  ('resident.permanent_delete', 'Permanently delete residents'),
  ('occupancy.view', 'View property occupancy records'),
  ('occupancy.create', 'Add property occupants'),
  ('occupancy.update', 'Update property occupants'),
  ('occupancy.move_out', 'Move out occupants'),
  ('occupancy.change_status', 'Change occupancy status'),
  ('apierror.list', 'View API error logs'),
  ('apierror.delete', 'Delete API error logs')
ON DUPLICATE KEY UPDATE
  description = VALUES(description);


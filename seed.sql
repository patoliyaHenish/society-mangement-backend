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

-- Insert society & user permissions
INSERT IGNORE INTO permissions (permissionName, description) VALUES
  ('societies.view', 'View societies'),
  ('societies.create', 'Create societies'),
  ('societies.update', 'Update societies'),
  ('societies.delete', 'Delete societies'),
  ('societies.create_admin', 'Create society admin'),
  ('societies.update_admin', 'Update society admin'),
  ('permissions.view', 'View permissions');
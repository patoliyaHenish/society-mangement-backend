CREATE TABLE IF NOT EXISTS roles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  roleName VARCHAR(255) UNIQUE NOT NULL,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS permissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  permissionName VARCHAR(255) UNIQUE NOT NULL,
  description TEXT,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS role_permissions (
  roleId INT NOT NULL,
  permissionId INT NOT NULL,
  PRIMARY KEY (roleId, permissionId),
  FOREIGN KEY (roleId) REFERENCES roles(id) ON DELETE CASCADE,
  FOREIGN KEY (permissionId) REFERENCES permissions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS users (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    role_id INT NOT NULL,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(255) NULL UNIQUE,
    mobile VARCHAR(20) NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    profile_image VARCHAR(500) NULL,
    status ENUM('active', 'inactive', 'suspended') NOT NULL DEFAULT 'active',
    last_login_at TIMESTAMP NULL DEFAULT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP NULL DEFAULT NULL,
    CONSTRAINT chk_users_contact CHECK (email IS NOT NULL OR mobile IS NOT NULL),
    FOREIGN KEY (role_id) REFERENCES roles(id)
);

CREATE TABLE IF NOT EXISTS societies (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    society_code VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(200) NOT NULL,
    slug VARCHAR(220) NOT NULL UNIQUE,
    society_type ENUM('residential', 'commercial', 'mixed', 'other') NOT NULL DEFAULT 'residential',
    description TEXT NULL,
    logo VARCHAR(500) NULL,
    contact_person VARCHAR(150) NULL,
    contact_email VARCHAR(255) NULL,
    contact_mobile VARCHAR(20) NULL,
    address TEXT NOT NULL,
    city VARCHAR(100) NOT NULL,
    state VARCHAR(100) NOT NULL,
    country VARCHAR(100) NOT NULL DEFAULT 'India',
    pincode VARCHAR(10) NULL,
    status ENUM('active', 'inactive', 'suspended') NOT NULL DEFAULT 'active',
    created_by BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP NULL DEFAULT NULL,
    CONSTRAINT fk_societies_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
    INDEX idx_societies_status (status),
    INDEX idx_societies_city (city)
);

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS society_id BIGINT UNSIGNED NULL AFTER role_id;

ALTER TABLE societies
    MODIFY COLUMN society_type ENUM('residential', 'commercial', 'mixed', 'apartment', 'row_house_society', 'cooperative_housing_society', 'residential_township', 'other') NOT NULL DEFAULT 'residential';

ALTER TABLE societies
    ADD COLUMN IF NOT EXISTS status_updated_at TIMESTAMP NULL AFTER status;

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS status_updated_at TIMESTAMP NULL AFTER status;

ALTER TABLE societies
    ADD COLUMN IF NOT EXISTS note TEXT NULL AFTER description;
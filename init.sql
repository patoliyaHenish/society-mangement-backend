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

CREATE TABLE IF NOT EXISTS society_structures (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    society_id BIGINT UNSIGNED NOT NULL,
    parent_id BIGINT UNSIGNED NULL,
    name VARCHAR(150) NOT NULL,
    structure_type ENUM(
        'colony',
        'street',
        'block',
        'wing',
        'floor'
    ) NOT NULL,
    display_order INT NOT NULL DEFAULT 0,
    status ENUM(
        'active',
        'inactive'
    ) NOT NULL DEFAULT 'active',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_society_structure (society_id, id),
    INDEX idx_structure_society (society_id),
    INDEX idx_structure_parent (society_id, parent_id),
    CONSTRAINT fk_structure_society
        FOREIGN KEY (society_id)
        REFERENCES societies(id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_structure_parent
        FOREIGN KEY (society_id, parent_id)
        REFERENCES society_structures(society_id, id)
        ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS properties (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    society_id BIGINT UNSIGNED NOT NULL,
    structure_id BIGINT UNSIGNED NULL,
    property_number VARCHAR(50) NOT NULL,
    property_type ENUM(
        'flat',
        'row_house',
        'bungalow',
        'shop',
        'office',
        'other'
    ) NOT NULL DEFAULT 'flat',
    bhk_type VARCHAR(20) NULL,
    area DECIMAL(10,2) NULL,
    area_unit ENUM(
        'sq_ft',
        'sq_m'
    ) NOT NULL DEFAULT 'sq_ft',
    occupancy_status ENUM(
        'occupied',
        'vacant'
    ) NOT NULL DEFAULT 'vacant',
    property_status ENUM(
        'active',
        'on_hold',
        'inactive'
    ) NOT NULL DEFAULT 'active',
    hold_reason TEXT NULL,
    hold_at DATETIME NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_society_property (society_id, property_number),
    UNIQUE KEY uq_property_society_id (society_id, id),
    INDEX idx_property_society_status (society_id, property_status),
    INDEX idx_property_structure (society_id, structure_id),
    CONSTRAINT fk_property_society
        FOREIGN KEY (society_id)
        REFERENCES societies(id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_property_structure
        FOREIGN KEY (society_id, structure_id)
        REFERENCES society_structures(society_id, id)
        ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS property_residents (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    society_id BIGINT UNSIGNED NOT NULL,
    property_id BIGINT UNSIGNED NOT NULL,
    resident_name VARCHAR(150) NOT NULL,
    mobile VARCHAR(20) NOT NULL,
    resident_type ENUM(
        'owner',
        'tenant',
        'family_member'
    ) NOT NULL DEFAULT 'family_member',
    is_primary_contact BOOLEAN NOT NULL DEFAULT FALSE,
    status ENUM(
        'active',
        'inactive'
    ) NOT NULL DEFAULT 'active',
    move_in_date DATE NULL,
    move_out_date DATE NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_resident_property (society_id, property_id),
    INDEX idx_resident_mobile (mobile),
    INDEX idx_resident_status (society_id, status),
    CONSTRAINT fk_resident_property
        FOREIGN KEY (society_id, property_id)
        REFERENCES properties(society_id, id)
        ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS properties (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    society_id BIGINT UNSIGNED NOT NULL,
    structure_id BIGINT UNSIGNED NULL,
    property_number VARCHAR(50) NOT NULL,
    property_type ENUM(
        'flat',
        'row_house',
        'bungalow',
        'shop',
        'office',
        'other'
    ) NOT NULL DEFAULT 'flat',
    bhk_type VARCHAR(20) NULL,
    area DECIMAL(10,2) NULL,
    area_unit ENUM(
        'sq_ft',
        'sq_m'
    ) NOT NULL DEFAULT 'sq_ft',
    occupancy_status ENUM(
        'occupied',
        'vacant'
    ) NOT NULL DEFAULT 'vacant',
    property_status ENUM(
        'active',
        'on_hold',
        'inactive'
    ) NOT NULL DEFAULT 'active',
    hold_reason TEXT NULL,
    hold_at DATETIME NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_society_property (society_id, property_number),
    UNIQUE KEY uq_property_society_id (society_id, id),
    INDEX idx_property_society_status (society_id, property_status),
    INDEX idx_property_structure (society_id, structure_id),
    CONSTRAINT fk_property_society
        FOREIGN KEY (society_id)
        REFERENCES societies(id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_property_structure
        FOREIGN KEY (society_id, structure_id)
        REFERENCES society_structures(society_id, id)
        ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS property_residents (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    society_id BIGINT UNSIGNED NOT NULL,
    property_id BIGINT UNSIGNED NOT NULL,
    resident_name VARCHAR(150) NOT NULL,
    mobile VARCHAR(20) NOT NULL,
    resident_type ENUM(
        'owner',
        'tenant',
        'family_member'
    ) NOT NULL DEFAULT 'family_member',
    is_primary_contact BOOLEAN NOT NULL DEFAULT FALSE,
    status ENUM(
        'active',
        'inactive'
    ) NOT NULL DEFAULT 'active',
    move_in_date DATE NULL,
    move_out_date DATE NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_resident_property (society_id, property_id),
    INDEX idx_resident_mobile (mobile),
    INDEX idx_resident_status (society_id, status),
    CONSTRAINT fk_resident_property
        FOREIGN KEY (society_id, property_id)
        REFERENCES properties(society_id, id)
        ON DELETE RESTRICT
);

ALTER TABLE property_residents
ADD UNIQUE KEY uq_society_resident (society_id, id);

CREATE TABLE IF NOT EXISTS structure_responsibilities (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    society_id BIGINT UNSIGNED NOT NULL,
    structure_id BIGINT UNSIGNED NOT NULL,
    resident_id BIGINT UNSIGNED NOT NULL,
    designation ENUM(
        'colony_head'
    ) NOT NULL DEFAULT 'colony_head',
    start_date DATE NOT NULL,
    end_date DATE NULL,
    status ENUM(
        'active',
        'inactive'
    ) NOT NULL DEFAULT 'active',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    active_structure_id BIGINT UNSIGNED
        GENERATED ALWAYS AS (
            CASE WHEN status = 'active' THEN structure_id ELSE NULL END
        ) STORED,
    UNIQUE KEY uq_active_structure_head (
        society_id,
        active_structure_id,
        designation
    ),
    INDEX idx_responsibility_resident (society_id, resident_id),
    CONSTRAINT fk_responsibility_structure
        FOREIGN KEY (society_id, structure_id)
        REFERENCES society_structures(society_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_responsibility_resident
        FOREIGN KEY (society_id, resident_id)
        REFERENCES property_residents(society_id, id)
        ON DELETE RESTRICT
);

ALTER TABLE societies
    DROP COLUMN IF EXISTS description,
    DROP COLUMN IF EXISTS logo;
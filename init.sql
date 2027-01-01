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

CREATE TABLE IF NOT EXISTS residents (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    society_id BIGINT UNSIGNED NOT NULL,
    name VARCHAR(150) NOT NULL,
    mobile VARCHAR(20) NOT NULL,
    email VARCHAR(150) NULL,
    profile_image VARCHAR(500) NULL,
    user_id BIGINT UNSIGNED NULL,
    status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_resident_society_mobile (society_id, mobile),
    UNIQUE KEY uq_resident_society_id (society_id, id),
    INDEX idx_residents_society (society_id),
    INDEX idx_residents_mobile (mobile),
    INDEX idx_residents_status (status),
    INDEX idx_residents_user (user_id),
    CONSTRAINT fk_resident_society
        FOREIGN KEY (society_id)
        REFERENCES societies(id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_resident_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE SET NULL
);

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
        REFERENCES residents(society_id, id)
        ON DELETE RESTRICT
);

ALTER TABLE societies
    DROP COLUMN IF EXISTS description,
    DROP COLUMN IF EXISTS logo;


-- Property Management updates: notes column and occupancy/type indexes
ALTER TABLE properties
    ADD COLUMN IF NOT EXISTS notes TEXT NULL AFTER hold_at,
    ADD INDEX IF NOT EXISTS idx_property_society_occupancy (society_id, occupancy_status),
    ADD INDEX IF NOT EXISTS idx_property_society_type (society_id, property_type);


-- Property Management updates: individual floors for Row House and Bungalow properties
CREATE TABLE IF NOT EXISTS property_floors (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    society_id BIGINT UNSIGNED NOT NULL,
    property_id BIGINT UNSIGNED NOT NULL,
    floor_name VARCHAR(100) NOT NULL,
    display_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_property_floor_name (society_id, property_id, floor_name),
    INDEX idx_property_floors_society_property (society_id, property_id),
    CONSTRAINT fk_property_floor_property
        FOREIGN KEY (society_id, property_id)
        REFERENCES properties(society_id, id)
        ON DELETE RESTRICT
);

-- Society theme color
ALTER TABLE societies
    ADD COLUMN IF NOT EXISTS theme_color VARCHAR(30) NULL DEFAULT 'emerald';

-- B. property_owners: Stores primary owners and co-owners with history
CREATE TABLE IF NOT EXISTS property_owners (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    society_id BIGINT UNSIGNED NOT NULL,
    property_id BIGINT UNSIGNED NOT NULL,
    resident_id BIGINT UNSIGNED NOT NULL,
    ownership_type ENUM('primary', 'co_owner') NOT NULL DEFAULT 'primary',
    ownership_percentage DECIMAL(5,2) NOT NULL DEFAULT 100.00,
    start_date DATE NOT NULL,
    end_date DATE NULL,
    status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_po_society_property (society_id, property_id),
    INDEX idx_po_resident (resident_id),
    INDEX idx_po_status (status),
    INDEX idx_po_ownership_type (ownership_type),
    CONSTRAINT chk_po_percentage
        CHECK (ownership_percentage > 0 AND ownership_percentage <= 100),
    CONSTRAINT fk_po_property
        FOREIGN KEY (society_id, property_id)
        REFERENCES properties(society_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_po_resident
        FOREIGN KEY (society_id, resident_id)
        REFERENCES residents(society_id, id)
        ON DELETE RESTRICT
);

-- C. property_tenants: Stores tenant records separately from owners
CREATE TABLE IF NOT EXISTS property_tenants (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    society_id BIGINT UNSIGNED NOT NULL,
    property_id BIGINT UNSIGNED NOT NULL,
    resident_id BIGINT UNSIGNED NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NULL,
    agreement_file VARCHAR(500) NULL,
    security_deposit DECIMAL(12,2) NULL,
    monthly_rent DECIMAL(12,2) NULL,
    status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_pt_society_property (society_id, property_id),
    INDEX idx_pt_resident (resident_id),
    INDEX idx_pt_status (status),
    CONSTRAINT fk_pt_property
        FOREIGN KEY (society_id, property_id)
        REFERENCES properties(society_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_pt_resident
        FOREIGN KEY (society_id, resident_id)
        REFERENCES residents(society_id, id)
        ON DELETE RESTRICT
);

-- D. property_family_members: Stores family-member associations
CREATE TABLE IF NOT EXISTS property_family_members (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    society_id BIGINT UNSIGNED NOT NULL,
    property_id BIGINT UNSIGNED NOT NULL,
    resident_id BIGINT UNSIGNED NOT NULL,
    related_to_resident_id BIGINT UNSIGNED NOT NULL,
    relationship ENUM(
        'father',
        'mother',
        'son',
        'daughter',
        'spouse',
        'brother',
        'sister',
        'other'
    ) NOT NULL DEFAULT 'other',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_pfm_association (society_id, property_id, resident_id, related_to_resident_id),
    INDEX idx_pfm_society_property (society_id, property_id),
    INDEX idx_pfm_resident (resident_id),
    INDEX idx_pfm_related_resident (related_to_resident_id),
    CONSTRAINT fk_pfm_property
        FOREIGN KEY (society_id, property_id)
        REFERENCES properties(society_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_pfm_resident
        FOREIGN KEY (society_id, resident_id)
        REFERENCES residents(society_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_pfm_related_resident
        FOREIGN KEY (society_id, related_to_resident_id)
        REFERENCES residents(society_id, id)
        ON DELETE RESTRICT
);

-- Resident Management additional profile fields
ALTER TABLE residents
    ADD COLUMN IF NOT EXISTS residential_address TEXT NULL AFTER profile_image,
    ADD COLUMN IF NOT EXISTS move_in_date DATE NULL AFTER residential_address,
    ADD COLUMN IF NOT EXISTS notes TEXT NULL AFTER move_in_date;

ALTER TABLE residents
    DROP COLUMN IF EXISTS profile_image;

ALTER TABLE property_tenants
    MODIFY COLUMN status ENUM('active', 'completed', 'terminated', 'inactive') NOT NULL DEFAULT 'active';

ALTER TABLE property_family_members
    ADD COLUMN IF NOT EXISTS status ENUM('active', 'inactive') NOT NULL DEFAULT 'active' AFTER relationship,
    ADD COLUMN IF NOT EXISTS start_date DATE NULL AFTER status,
    ADD COLUMN IF NOT EXISTS end_date DATE NULL AFTER start_date,
    ADD COLUMN IF NOT EXISTS notes TEXT NULL AFTER end_date;

CREATE TABLE IF NOT EXISTS resident_activity_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    society_id BIGINT UNSIGNED NOT NULL,
    resident_id BIGINT UNSIGNED NULL,
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(100) NOT NULL,
    entity_id BIGINT UNSIGNED NULL,
    old_values JSON NULL,
    new_values JSON NULL,
    performed_by BIGINT UNSIGNED NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ral_society (society_id),
    INDEX idx_ral_resident (resident_id),
    INDEX idx_ral_created_at (created_at),
    CONSTRAINT fk_ral_society
        FOREIGN KEY (society_id)
        REFERENCES societies(id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_ral_resident
        FOREIGN KEY (resident_id)
        REFERENCES residents(id)
        ON DELETE SET NULL,
    CONSTRAINT fk_ral_performed_by
        FOREIGN KEY (performed_by)
        REFERENCES users(id)
        ON DELETE SET NULL
);

ALTER TABLE property_tenants
    MODIFY COLUMN status ENUM('active', 'completed', 'terminated', 'inactive') NOT NULL DEFAULT 'active';

ALTER TABLE property_family_members
    ADD COLUMN IF NOT EXISTS status ENUM('active', 'inactive') NOT NULL DEFAULT 'active' AFTER relationship,
    ADD COLUMN IF NOT EXISTS start_date DATE NULL AFTER status,
    ADD COLUMN IF NOT EXISTS end_date DATE NULL AFTER start_date,
    ADD COLUMN IF NOT EXISTS notes TEXT NULL AFTER end_date;

CREATE TABLE IF NOT EXISTS resident_activity_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    society_id BIGINT UNSIGNED NOT NULL,
    resident_id BIGINT UNSIGNED NULL,
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(100) NOT NULL,
    entity_id BIGINT UNSIGNED NULL,
    old_values JSON NULL,
    new_values JSON NULL,
    performed_by BIGINT UNSIGNED NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ral_society (society_id),
    INDEX idx_ral_resident (resident_id),
    INDEX idx_ral_created_at (created_at),
    CONSTRAINT fk_ral_society
        FOREIGN KEY (society_id)
        REFERENCES societies(id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_ral_resident
        FOREIGN KEY (resident_id)
        REFERENCES residents(id)
        ON DELETE SET NULL,
    CONSTRAINT fk_ral_performed_by
        FOREIGN KEY (performed_by)
        REFERENCES users(id)
        ON DELETE SET NULL
);

-- Resident Management Upgrade (001_resident_management_upgrade.sql)
ALTER TABLE residents
    ADD COLUMN IF NOT EXISTS resident_code VARCHAR(50) NULL AFTER user_id,
    ADD COLUMN IF NOT EXISTS profile_image VARCHAR(500) NULL AFTER email,
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP NULL AFTER updated_at;

ALTER TABLE property_owners
    MODIFY COLUMN ownership_percentage DECIMAL(5,2) NULL DEFAULT NULL,
    MODIFY COLUMN status ENUM('active', 'ended', 'inactive') NOT NULL DEFAULT 'active',
    ADD COLUMN IF NOT EXISTS notes TEXT NULL AFTER status;

ALTER TABLE property_tenants
    ADD COLUMN IF NOT EXISTS tenant_type ENUM('primary_tenant', 'additional_tenant') NOT NULL DEFAULT 'primary_tenant' AFTER resident_id,
    MODIFY COLUMN status ENUM('active', 'completed', 'terminated', 'inactive') NOT NULL DEFAULT 'active',
    ADD COLUMN IF NOT EXISTS notes TEXT NULL AFTER status;

ALTER TABLE property_family_members
    MODIFY COLUMN related_to_resident_id BIGINT UNSIGNED NULL,
    MODIFY COLUMN relationship ENUM(
        'father',
        'mother',
        'husband',
        'wife',
        'son',
        'daughter',
        'spouse',
        'brother',
        'sister',
        'other'
    ) NOT NULL DEFAULT 'other',
    ADD COLUMN IF NOT EXISTS custom_relationship VARCHAR(100) NULL AFTER relationship,
    ADD COLUMN IF NOT EXISTS status ENUM('active', 'inactive') NOT NULL DEFAULT 'active' AFTER custom_relationship,
    ADD COLUMN IF NOT EXISTS start_date DATE NULL AFTER status,
    ADD COLUMN IF NOT EXISTS end_date DATE NULL AFTER start_date,
    ADD COLUMN IF NOT EXISTS notes TEXT NULL AFTER end_date;

ALTER TABLE resident_activity_logs
    ADD COLUMN IF NOT EXISTS description TEXT NULL AFTER entity_id;

-- Add status_updated_at to society_structures if missing
ALTER TABLE society_structures ADD COLUMN IF NOT EXISTS status_updated_at DATETIME NULL;

-- Add status_updated_at and occupancy_updated_at to properties
ALTER TABLE properties ADD COLUMN status_updated_at DATETIME NULL;
ALTER TABLE properties ADD COLUMN occupancy_updated_at DATETIME NULL;

-- Remove residential_address from residents
ALTER TABLE residents DROP COLUMN residential_address;

-- Add status_updated_at to residents
ALTER TABLE residents ADD COLUMN status_updated_at DATETIME NULL;

-- Replace residents.name with first_name and last_name
ALTER TABLE residents
  ADD COLUMN first_name VARCHAR(100) NOT NULL DEFAULT '' AFTER society_id,
  ADD COLUMN last_name VARCHAR(100) NULL AFTER first_name;

UPDATE residents
SET
  first_name = SUBSTRING_INDEX(TRIM(name), ' ', 1),
  last_name = NULLIF(TRIM(SUBSTRING(TRIM(name), LENGTH(SUBSTRING_INDEX(TRIM(name), ' ', 1)) + 1)), '')
WHERE name IS NOT NULL;

ALTER TABLE residents DROP COLUMN name;

-- Soft delete columns for societies, society_structures, properties, and residents
ALTER TABLE societies
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS deleted_by BIGINT UNSIGNED NULL DEFAULT NULL;

ALTER TABLE society_structures
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS deleted_by BIGINT UNSIGNED NULL DEFAULT NULL;

ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS deleted_by BIGINT UNSIGNED NULL DEFAULT NULL;

ALTER TABLE residents
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS deleted_by BIGINT UNSIGNED NULL DEFAULT NULL;

-- Add status_updated_by to societies and society_structures
ALTER TABLE societies
  ADD COLUMN IF NOT EXISTS status_updated_by BIGINT UNSIGNED NULL DEFAULT NULL;

ALTER TABLE society_structures
  ADD COLUMN IF NOT EXISTS status_updated_by BIGINT UNSIGNED NULL DEFAULT NULL;

-- Add status_updated_by to properties
ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS status_updated_by BIGINT UNSIGNED NULL DEFAULT NULL;

-- Add wp_number to residents
ALTER TABLE residents
  ADD COLUMN IF NOT EXISTS wp_number VARCHAR(20) NULL AFTER mobile;

-- Add occupancy_updated_by to properties
ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS occupancy_updated_by BIGINT UNSIGNED NULL DEFAULT NULL;

-- Add status change metadata columns to residents
ALTER TABLE residents
  ADD COLUMN IF NOT EXISTS status_reason VARCHAR(500) NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS effective_date DATE NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS status_notes TEXT NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS status_updated_by BIGINT UNSIGNED NULL DEFAULT NULL;

-- Status-Based Business Rules Migration
-- 1. Ensure societies.status supports pending, active, suspended, inactive
ALTER TABLE societies
  MODIFY COLUMN status ENUM('pending', 'active', 'suspended', 'inactive') NOT NULL DEFAULT 'pending';

-- 2. Ensure residents.status supports active, inactive, moved_out, suspended
ALTER TABLE residents
  MODIFY COLUMN status ENUM('active', 'inactive', 'moved_out', 'suspended') NOT NULL DEFAULT 'active';

-- 3. Replace status_history with common audit_logs table (renamed from resident_activity_logs)
RENAME TABLE resident_activity_logs TO audit_logs;

ALTER TABLE audit_logs
  MODIFY COLUMN society_id INT NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS entity_type VARCHAR(50) NULL DEFAULT 'resident',
  ADD COLUMN IF NOT EXISTS entity_id BIGINT UNSIGNED NULL,
  ADD COLUMN IF NOT EXISTS old_status VARCHAR(50) NULL,
  ADD COLUMN IF NOT EXISTS new_status VARCHAR(50) NULL,
  ADD COLUMN IF NOT EXISTS reason VARCHAR(500) NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS effective_date DATE NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS changed_by BIGINT UNSIGNED NULL DEFAULT NULL;

-- 4. Drop unused occupancy columns from properties
ALTER TABLE properties
  DROP COLUMN occupancy_status,
  DROP COLUMN occupancy_updated_at,
  DROP COLUMN occupancy_updated_by;


-- 5. Ownership module improvements: document fields
ALTER TABLE property_owners
  ADD COLUMN IF NOT EXISTS document_number VARCHAR(100) NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS registration_date DATE NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS document_url VARCHAR(500) NULL DEFAULT NULL;

-- 6. Ownership status history table
CREATE TABLE IF NOT EXISTS ownership_status_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ownership_id BIGINT UNSIGNED NOT NULL,
  previous_status ENUM('active', 'ended', 'inactive') NULL,
  new_status ENUM('active', 'ended', 'inactive') NOT NULL,
  effective_date DATE NOT NULL,
  reason VARCHAR(255) NOT NULL,
  notes TEXT NULL,
  changed_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_osh_ownership_id (ownership_id),
  INDEX idx_osh_effective_date (effective_date),
  CONSTRAINT fk_osh_ownership
    FOREIGN KEY (ownership_id)
    REFERENCES property_owners(id)
    ON DELETE CASCADE,
  CONSTRAINT fk_osh_changed_by
    FOREIGN KEY (changed_by)
    REFERENCES users(id)
    ON DELETE SET NULL
);

-- 7. Ownership document metadata columns
ALTER TABLE property_owners
  ADD COLUMN IF NOT EXISTS document_name VARCHAR(255) NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS document_size BIGINT UNSIGNED NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS document_uploaded_by BIGINT UNSIGNED NULL DEFAULT NULL;

-- 8. Ownership audit: composite index for active ownership lookups & locking
CREATE INDEX idx_po_society_property_status
  ON property_owners (society_id, property_id, status);

-- 9. Multi-Floor Property Ownership and Tenancy Management
-- Extend existing property_floors table with floor_number, status, and composite unique key
ALTER TABLE property_floors
  ADD COLUMN IF NOT EXISTS floor_number INT NULL DEFAULT NULL AFTER floor_name,
  ADD COLUMN IF NOT EXISTS status ENUM('active', 'inactive') NOT NULL DEFAULT 'active' AFTER display_order,
  ADD UNIQUE INDEX IF NOT EXISTS uq_property_floor_number (society_id, property_id, floor_number),
  ADD UNIQUE INDEX IF NOT EXISTS uq_property_floor_scope (society_id, property_id, id),
  ADD INDEX IF NOT EXISTS idx_property_floors_status (society_id, property_id, status);

-- Add nullable floor_id to property_owners (NULL = Whole Property)
ALTER TABLE property_owners
  ADD COLUMN IF NOT EXISTS floor_id BIGINT UNSIGNED NULL DEFAULT NULL AFTER property_id,
  ADD INDEX IF NOT EXISTS idx_po_society_property_floor_status (society_id, property_id, floor_id, status),
  ADD CONSTRAINT fk_po_floor
    FOREIGN KEY (society_id, property_id, floor_id)
    REFERENCES property_floors (society_id, property_id, id)
    ON DELETE RESTRICT;

-- Add nullable floor_id to property_tenants (NULL = Whole Property)
ALTER TABLE property_tenants
  ADD COLUMN IF NOT EXISTS floor_id BIGINT UNSIGNED NULL DEFAULT NULL AFTER property_id,
  ADD INDEX IF NOT EXISTS idx_pt_society_property_floor_status (society_id, property_id, floor_id, status),
  ADD CONSTRAINT fk_pt_floor
    FOREIGN KEY (society_id, property_id, floor_id)
    REFERENCES property_floors (society_id, property_id, id)
    ON DELETE RESTRICT;

-- 10. Property Occupancy Management
CREATE TABLE IF NOT EXISTS property_occupants (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  society_id BIGINT UNSIGNED NOT NULL,
  property_id BIGINT UNSIGNED NOT NULL,
  floor_id BIGINT UNSIGNED NULL DEFAULT NULL,
  resident_id BIGINT UNSIGNED NOT NULL,
  primary_resident_id BIGINT UNSIGNED NULL DEFAULT NULL,
  occupant_type ENUM('owner', 'tenant', 'owner_family', 'tenant_family', 'other') NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NULL DEFAULT NULL,
  relationship_to_primary_occupant VARCHAR(100) NULL DEFAULT NULL,
  remarks TEXT NULL DEFAULT NULL,
  status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_pocc_society_property (society_id, property_id),
  INDEX idx_pocc_property_floor_status (society_id, property_id, floor_id, status),
  INDEX idx_pocc_resident (society_id, resident_id),
  INDEX idx_pocc_type_status (occupant_type, status),
  CONSTRAINT fk_pocc_society
    FOREIGN KEY (society_id)
    REFERENCES societies (id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_pocc_property
    FOREIGN KEY (society_id, property_id)
    REFERENCES properties (society_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_pocc_floor
    FOREIGN KEY (society_id, property_id, floor_id)
    REFERENCES property_floors (society_id, property_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_pocc_resident
    FOREIGN KEY (society_id, resident_id)
    REFERENCES residents (society_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_pocc_primary_resident
    FOREIGN KEY (society_id, primary_resident_id)
    REFERENCES residents (society_id, id)
    ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS property_occupancy_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  society_id BIGINT UNSIGNED NOT NULL,
  occupancy_id BIGINT UNSIGNED NOT NULL,
  action VARCHAR(50) NOT NULL,
  previous_values JSON NULL DEFAULT NULL,
  new_values JSON NULL DEFAULT NULL,
  reason VARCHAR(255) NULL DEFAULT NULL,
  remarks TEXT NULL DEFAULT NULL,
  performed_by BIGINT UNSIGNED NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_poh_society_occupancy (society_id, occupancy_id),
  INDEX idx_poh_created_at (created_at),
  CONSTRAINT fk_poh_society
    FOREIGN KEY (society_id)
    REFERENCES societies (id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_poh_occupancy
    FOREIGN KEY (occupancy_id)
    REFERENCES property_occupants (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_poh_performed_by
    FOREIGN KEY (performed_by)
    REFERENCES users (id)
    ON DELETE SET NULL
);

-- 11. Tenants Module Enhancements: termination metadata & status history
ALTER TABLE property_tenants
  ADD COLUMN IF NOT EXISTS owner_resident_id BIGINT UNSIGNED NULL DEFAULT NULL AFTER resident_id,
  ADD COLUMN IF NOT EXISTS termination_date DATE NULL DEFAULT NULL AFTER end_date,
  ADD COLUMN IF NOT EXISTS termination_reason VARCHAR(255) NULL DEFAULT NULL AFTER termination_date,
  ADD INDEX IF NOT EXISTS idx_pt_owner_resident (society_id, owner_resident_id);

CREATE TABLE IF NOT EXISTS tenant_status_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  previous_status ENUM('active', 'completed', 'terminated', 'inactive') NULL,
  new_status ENUM('active', 'completed', 'terminated', 'inactive') NOT NULL,
  effective_date DATE NOT NULL,
  reason VARCHAR(255) NOT NULL,
  notes TEXT NULL,
  changed_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_tsh_tenant_id (tenant_id),
  INDEX idx_tsh_effective_date (effective_date),
  CONSTRAINT fk_tsh_tenant
    FOREIGN KEY (tenant_id)
    REFERENCES property_tenants (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_tsh_changed_by
    FOREIGN KEY (changed_by)
    REFERENCES users (id)
    ON DELETE SET NULL
);

-- API Error Logs
CREATE TABLE IF NOT EXISTS api_error (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  error_type VARCHAR(60) NOT NULL DEFAULT 'server_error',
  status_code INT NOT NULL DEFAULT 500,
  message VARCHAR(500) NULL,
  error_message TEXT NULL,
  error_stack TEXT NULL,
  method VARCHAR(16) NULL,
  api_url VARCHAR(500) NULL,
  user_id BIGINT UNSIGNED NULL,
  ip_address VARCHAR(64) NULL,
  params JSON NULL,
  query JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX idx_api_error_type (error_type),
  INDEX idx_api_error_created_at (created_at),
  INDEX idx_api_error_user_id (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Change property area column to text/varchar to support dimensions & text values
ALTER TABLE properties
  MODIFY COLUMN area VARCHAR(100) NULL;

-- Add created_by and updated_by to societies, society_structures, and properties
ALTER TABLE societies
  ADD COLUMN IF NOT EXISTS updated_by BIGINT UNSIGNED NULL DEFAULT NULL;

ALTER TABLE society_structures
  ADD COLUMN IF NOT EXISTS created_by BIGINT UNSIGNED NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS updated_by BIGINT UNSIGNED NULL DEFAULT NULL;

ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS created_by BIGINT UNSIGNED NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS updated_by BIGINT UNSIGNED NULL DEFAULT NULL;

-- Add created_by and updated_by to residents and property_owners
ALTER TABLE residents
  ADD COLUMN IF NOT EXISTS created_by BIGINT UNSIGNED NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS updated_by BIGINT UNSIGNED NULL DEFAULT NULL;

ALTER TABLE property_owners
  ADD COLUMN IF NOT EXISTS created_by BIGINT UNSIGNED NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS updated_by BIGINT UNSIGNED NULL DEFAULT NULL;

-- Remove society_id column from residents table
-- 1. Drop foreign keys referencing residents(society_id, id)
ALTER TABLE structure_responsibilities
  DROP FOREIGN KEY IF EXISTS fk_responsibility_resident;

ALTER TABLE property_owners
  DROP FOREIGN KEY IF EXISTS fk_po_resident;

ALTER TABLE property_tenants
  DROP FOREIGN KEY IF EXISTS fk_pt_resident;

ALTER TABLE property_family_members
  DROP FOREIGN KEY IF EXISTS fk_pfm_resident,
  DROP FOREIGN KEY IF EXISTS fk_pfm_related_resident;

ALTER TABLE property_occupants
  DROP FOREIGN KEY IF EXISTS fk_pocc_resident,
  DROP FOREIGN KEY IF EXISTS fk_pocc_primary_resident;

-- 2. Drop FK, indexes, and society_id column on residents
ALTER TABLE residents
  DROP FOREIGN KEY IF EXISTS fk_resident_society;

ALTER TABLE residents
  DROP INDEX IF EXISTS uq_resident_society_mobile,
  DROP INDEX IF EXISTS uq_resident_society_id,
  DROP INDEX IF EXISTS idx_residents_society,
  DROP COLUMN IF EXISTS society_id;

-- 3. Re-add foreign keys referencing residents(id)
ALTER TABLE structure_responsibilities
  ADD CONSTRAINT fk_responsibility_resident
    FOREIGN KEY (resident_id) REFERENCES residents(id) ON DELETE RESTRICT;

ALTER TABLE property_owners
  ADD CONSTRAINT fk_po_resident
    FOREIGN KEY (resident_id) REFERENCES residents(id) ON DELETE RESTRICT;

ALTER TABLE property_tenants
  ADD CONSTRAINT fk_pt_resident
    FOREIGN KEY (resident_id) REFERENCES residents(id) ON DELETE RESTRICT;

ALTER TABLE property_family_members
  ADD CONSTRAINT fk_pfm_resident
    FOREIGN KEY (resident_id) REFERENCES residents(id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_pfm_related_resident
    FOREIGN KEY (related_to_resident_id) REFERENCES residents(id) ON DELETE RESTRICT;

ALTER TABLE property_occupants
  DROP INDEX IF EXISTS fk_pocc_resident,
  DROP INDEX IF EXISTS fk_pocc_primary_resident;

ALTER TABLE property_occupants
  ADD CONSTRAINT fk_pocc_resident
    FOREIGN KEY (resident_id) REFERENCES residents(id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_pocc_primary_resident
    FOREIGN KEY (primary_resident_id) REFERENCES residents(id) ON DELETE RESTRICT;

-- Remove move_in_date column from residents table
ALTER TABLE residents
  DROP COLUMN IF EXISTS move_in_date;

-- Remove effective_date column from residents table
ALTER TABLE residents
  DROP COLUMN IF EXISTS effective_date;

-- Add unique resident_code column (e.g. SRID-A72A-5BC9)
ALTER TABLE residents
  ADD COLUMN IF NOT EXISTS resident_code VARCHAR(32) NULL AFTER id,
  ADD UNIQUE KEY IF NOT EXISTS uq_residents_resident_code (resident_code);

-- =========================================================================
-- Occupancy Cleanup & Ownership is_currently_residing Migration
-- =========================================================================

-- 1. Add is_currently_residing to property_owners
ALTER TABLE property_owners
  ADD COLUMN IF NOT EXISTS is_currently_residing BOOLEAN NOT NULL DEFAULT FALSE AFTER end_date;

-- 2. Drop foreign keys on property_occupancy_history and property_occupants
ALTER TABLE property_occupancy_history
  DROP FOREIGN KEY IF EXISTS fk_poh_society,
  DROP FOREIGN KEY IF EXISTS fk_poh_occupancy,
  DROP FOREIGN KEY IF EXISTS fk_poh_performed_by;

ALTER TABLE property_occupants
  DROP FOREIGN KEY IF EXISTS fk_pocc_society,
  DROP FOREIGN KEY IF EXISTS fk_pocc_property,
  DROP FOREIGN KEY IF EXISTS fk_pocc_floor,
  DROP FOREIGN KEY IF EXISTS fk_pocc_resident,
  DROP FOREIGN KEY IF EXISTS fk_pocc_primary_resident;

-- 3. Drop obsolete occupancy tables
DROP TABLE IF EXISTS property_occupancy_history;
DROP TABLE IF EXISTS property_occupants;

-- Add residing_updated_at to property_owners
ALTER TABLE property_owners
  ADD COLUMN IF NOT EXISTS residing_updated_at DATETIME NULL DEFAULT NULL AFTER is_currently_residing;



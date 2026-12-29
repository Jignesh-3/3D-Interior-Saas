-- =============================================================================
-- Multi-Studio Interior Approval, AI Call-to-Draft & 3D Walkthrough SaaS
-- MySQL 8+ Multi-Tenant Schema (InnoDB, utf8mb4_unicode_ci)
--
-- Non-Negotiable Architecture Rules Enforced:
--   1. All INR amounts use DECIMAL(12, 2) -- zero FLOAT/DOUBLE columns.
--   2. Every tenant-owned table has an indexed studio_id FK -> studios(id).
--   3. InnoDB engine supports row-level SELECT ... FOR UPDATE on
--      project_versions and studio_sequences.
--   4. Gapless FY invoice sequencing + Indian GST state_code/GSTIN/SAC-HSN.
--   5. Per-room site photos (project_room_photos) for Mumbai flat site reality.
-- =============================================================================

CREATE DATABASE IF NOT EXISTS interior_saas
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE interior_saas;

SET FOREIGN_KEY_CHECKS = 0;

-- -----------------------------------------------------------------------------
-- 1. studios (Tenant Root)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS studios (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    legal_name VARCHAR(200) NOT NULL,
    gstin VARCHAR(15) NOT NULL,
    state_code CHAR(2) NOT NULL COMMENT '2-digit Indian GST State Code (e.g. 27 = Maharashtra)',
    address TEXT NOT NULL,
    phone VARCHAR(20) NULL,
    email VARCHAR(150) NULL,
    invoice_prefix VARCHAR(20) NOT NULL DEFAULT 'INV',
    default_gst_rate DECIMAL(5, 2) NOT NULL DEFAULT 18.00,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_studios_gstin (gstin)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 2. users
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    studio_id BIGINT NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    email VARCHAR(150) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('SUPER_ADMIN', 'DESIGNER', 'CLIENT') NOT NULL,
    phone VARCHAR(20) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_users_studio_id (studio_id),
    UNIQUE KEY uq_users_studio_email (studio_id, email),
    CONSTRAINT fk_users_studio FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 3. rate_card_items
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rate_card_items (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    studio_id BIGINT NOT NULL,
    item_code VARCHAR(40) NOT NULL,
    name VARCHAR(150) NOT NULL,
    description TEXT NULL,
    slot_category ENUM('WALL', 'POP_CEILING', 'LAMINATE', 'FURNITURE', 'GENERAL') NOT NULL,
    unit_type ENUM('SQFT', 'SHEET', 'METER', 'LUMPSUM') NOT NULL,
    unit_rate DECIMAL(12, 2) NOT NULL,
    sac_hsn_code VARCHAR(20) NOT NULL COMMENT 'SAC/HSN code for Indian GST invoice',
    gst_rate_pct DECIMAL(5, 2) NOT NULL DEFAULT 18.00,
    material_meta JSON NULL COMMENT 'Three.js color, accent, roughness, metalness, pattern',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_rate_card_studio_id (studio_id),
    INDEX idx_rate_card_studio_cat (studio_id, slot_category),
    UNIQUE KEY uq_rate_card_studio_code (studio_id, item_code),
    CONSTRAINT fk_rate_card_studio FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 4. projects
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS projects (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    studio_id BIGINT NOT NULL,
    created_by_user_id BIGINT NULL,
    client_user_id BIGINT NULL,
    title VARCHAR(200) NOT NULL,
    flat_type VARCHAR(50) NOT NULL DEFAULT '2BHK',
    site_address TEXT NULL,
    client_name VARCHAR(150) NOT NULL,
    client_phone VARCHAR(20) NULL,
    client_email VARCHAR(150) NULL,
    client_gstin VARCHAR(15) NULL COMMENT 'Nullable for B2C unregistered flat owners',
    client_state_code CHAR(2) NOT NULL DEFAULT '27',
    target_budget DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    call_audio_path VARCHAR(500) NULL,
    call_transcript LONGTEXT NULL,
    ai_summary TEXT NULL,
    ai_raw_json JSON NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_projects_studio_id (studio_id),
    CONSTRAINT fk_projects_studio FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE RESTRICT,
    CONSTRAINT fk_projects_creator FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT fk_projects_client FOREIGN KEY (client_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 5. project_versions (Row-locked with SELECT ... FOR UPDATE on swap & lock)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS project_versions (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    studio_id BIGINT NOT NULL,
    project_id BIGINT NOT NULL,
    parent_version_id BIGINT NULL COMMENT 'Links v2+ paid revision back to locked parent',
    version_number INT NOT NULL DEFAULT 1,
    status ENUM('DRAFT', 'FINAL_LOCKED') NOT NULL DEFAULT 'DRAFT',
    is_paid_revision BOOLEAN NOT NULL DEFAULT FALSE,
    revision_fee DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    subtotal DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    cgst_total DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    sgst_total DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    igst_total DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    gst_total DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    live_total DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    budget_delta DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    otp_code VARCHAR(10) NULL,
    otp_expires_at DATETIME NULL,
    locked_at DATETIME NULL,
    locked_by_user_id BIGINT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_versions_studio_id (studio_id),
    INDEX idx_versions_project_id (project_id),
    UNIQUE KEY uq_project_version_num (studio_id, project_id, version_number),
    CONSTRAINT fk_versions_studio FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE RESTRICT,
    CONSTRAINT fk_versions_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    CONSTRAINT fk_versions_parent FOREIGN KEY (parent_version_id) REFERENCES project_versions(id) ON DELETE SET NULL,
    CONSTRAINT fk_versions_locked_by FOREIGN KEY (locked_by_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 6. project_rooms (is_verified gate enforced before FINAL_LOCKED)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS project_rooms (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    studio_id BIGINT NOT NULL,
    version_id BIGINT NOT NULL,
    room_code VARCHAR(40) NOT NULL COMMENT 'MAIN_DOOR, HALL, KITCHEN, MASTER_BEDROOM, WASHROOM',
    display_name VARCHAR(100) NOT NULL,
    length_ft DECIMAL(8, 2) NOT NULL,
    width_ft DECIMAL(8, 2) NOT NULL,
    height_ft DECIMAL(8, 2) NOT NULL DEFAULT 9.50,
    wardrobe_sqft DECIMAL(8, 2) NOT NULL DEFAULT 0.00 COMMENT 'Laminate/carpentry surface area in sq ft',
    deduction_sqft DECIMAL(8, 2) NOT NULL DEFAULT 0.00 COMMENT 'Openings/beams/columns wall deduction',
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    verified_at DATETIME NULL,
    verified_by_user_id BIGINT NULL,
    site_notes TEXT NULL,
    wall_overrides JSON NULL COMMENT 'Per-wall material slot_option_id & mounted decor presets',
    marker_x DECIMAL(8, 2) NOT NULL DEFAULT 0.00 COMMENT 'Three.js floor marker X position',
    marker_z DECIMAL(8, 2) NOT NULL DEFAULT 0.00 COMMENT 'Three.js floor marker Z position',
    display_order INT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_rooms_studio_id (studio_id),
    INDEX idx_rooms_version_id (version_id),
    UNIQUE KEY uq_version_room_code (version_id, room_code),
    CONSTRAINT fk_rooms_studio FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE RESTRICT,
    CONSTRAINT fk_rooms_version FOREIGN KEY (version_id) REFERENCES project_versions(id) ON DELETE CASCADE,
    CONSTRAINT fk_rooms_verified_by FOREIGN KEY (verified_by_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 7. project_room_photos (Mumbai beams, columns, offsets, switchboards)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS project_room_photos (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    studio_id BIGINT NOT NULL,
    room_id BIGINT NOT NULL,
    file_path VARCHAR(500) NOT NULL,
    file_url VARCHAR(500) NOT NULL,
    photo_tag ENUM('BEAM', 'COLUMN', 'OFFSET', 'SWITCHBOARD', 'WINDOW', 'PLUMBING', 'GENERAL') NOT NULL DEFAULT 'GENERAL',
    caption TEXT NULL,
    ai_annotations JSON NULL,
    uploaded_by_user_id BIGINT NULL,
    uploaded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_room_photos_studio_id (studio_id),
    INDEX idx_room_photos_room_id (room_id),
    CONSTRAINT fk_room_photos_studio FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE RESTRICT,
    CONSTRAINT fk_room_photos_room FOREIGN KEY (room_id) REFERENCES project_rooms(id) ON DELETE CASCADE,
    CONSTRAINT fk_room_photos_uploader FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 8. version_slot_options (Shortlisted 5-6 swatches per room slot)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS version_slot_options (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    studio_id BIGINT NOT NULL,
    version_id BIGINT NOT NULL,
    room_id BIGINT NOT NULL,
    rate_card_item_id BIGINT NULL,
    slot_category ENUM('WALL', 'POP_CEILING', 'LAMINATE') NOT NULL,
    option_label VARCHAR(150) NOT NULL,
    unit_type ENUM('SQFT', 'SHEET', 'METER', 'LUMPSUM') NOT NULL,
    sac_hsn_code VARCHAR(20) NOT NULL,
    gst_rate_pct DECIMAL(5, 2) NOT NULL DEFAULT 18.00,
    locked_rate DECIMAL(12, 2) NOT NULL,
    computed_qty DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    line_total DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    material_meta JSON NULL,
    match_score DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
    is_selected BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_slot_opts_studio_id (studio_id),
    INDEX idx_slot_opts_version_room_cat (version_id, room_id, slot_category),
    CONSTRAINT fk_slot_opts_studio FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE RESTRICT,
    CONSTRAINT fk_slot_opts_version FOREIGN KEY (version_id) REFERENCES project_versions(id) ON DELETE CASCADE,
    CONSTRAINT fk_slot_opts_room FOREIGN KEY (room_id) REFERENCES project_rooms(id) ON DELETE CASCADE,
    CONSTRAINT fk_slot_opts_rate_item FOREIGN KEY (rate_card_item_id) REFERENCES rate_card_items(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 9. selection_audit_logs (Immutable trail of swaps, verifications, locks)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS selection_audit_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    studio_id BIGINT NOT NULL,
    version_id BIGINT NOT NULL,
    actor_user_id BIGINT NULL,
    action VARCHAR(50) NOT NULL COMMENT 'SWAP, VERIFY_ROOM, REBUILD_DIMS, FINAL_LOCK, CLONE_V2',
    previous_state JSON NULL,
    new_state JSON NULL,
    delta_inr DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    remarks TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_audit_studio_id (studio_id),
    INDEX idx_audit_version_id (version_id),
    CONSTRAINT fk_audit_studio FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE RESTRICT,
    CONSTRAINT fk_audit_version FOREIGN KEY (version_id) REFERENCES project_versions(id) ON DELETE CASCADE,
    CONSTRAINT fk_audit_actor FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 10. studio_sequences (Gapless Indian FY sequential invoice counter)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS studio_sequences (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    studio_id BIGINT NOT NULL,
    financial_year VARCHAR(10) NOT NULL COMMENT 'e.g. 2026-27',
    doc_type ENUM('INVOICE', 'PROFORMA') NOT NULL DEFAULT 'INVOICE',
    prefix VARCHAR(30) NOT NULL DEFAULT 'INV',
    last_number INT NOT NULL DEFAULT 0,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_sequences_studio_id (studio_id),
    UNIQUE KEY uq_studio_fy_doc (studio_id, financial_year, doc_type),
    CONSTRAINT fk_sequences_studio FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 11. invoices (Immutable Indian GST Invoice / Proforma snapshot)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS invoices (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    studio_id BIGINT NOT NULL,
    project_id BIGINT NOT NULL,
    version_id BIGINT NOT NULL,
    invoice_number VARCHAR(64) NOT NULL,
    doc_type ENUM('INVOICE', 'PROFORMA') NOT NULL DEFAULT 'INVOICE',
    financial_year VARCHAR(10) NOT NULL,
    studio_gstin VARCHAR(15) NOT NULL,
    studio_state_code CHAR(2) NOT NULL,
    client_name VARCHAR(150) NOT NULL,
    client_gstin VARCHAR(15) NULL,
    client_state_code CHAR(2) NOT NULL,
    place_of_supply VARCHAR(100) NOT NULL,
    tax_type ENUM('CGST_SGST', 'IGST') NOT NULL,
    taxable_amount DECIMAL(12, 2) NOT NULL,
    cgst_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    sgst_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    igst_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    gst_total DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    grand_total DECIMAL(12, 2) NOT NULL,
    line_items_snapshot JSON NOT NULL,
    pdf_path VARCHAR(500) NULL,
    pdf_url VARCHAR(500) NULL,
    issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_invoices_studio_id (studio_id),
    INDEX idx_invoices_project_id (project_id),
    UNIQUE KEY uq_invoices_version (version_id),
    UNIQUE KEY uq_invoices_studio_number (studio_id, invoice_number),
    CONSTRAINT fk_invoices_studio FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE RESTRICT,
    CONSTRAINT fk_invoices_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE RESTRICT,
    CONSTRAINT fk_invoices_version FOREIGN KEY (version_id) REFERENCES project_versions(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;

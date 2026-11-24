-- CreateTable
CREATE TABLE `tenant` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `tenant_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `user` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `username` VARCHAR(80) NOT NULL,
    `email` VARCHAR(160) NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `full_name` VARCHAR(160) NOT NULL,
    `nric_enc` VARCHAR(255) NULL,
    `phone` VARCHAR(40) NULL,
    `position` VARCHAR(120) NULL,
    `employee_id` VARCHAR(60) NULL,
    `user_code` VARCHAR(60) NULL,
    `address` TEXT NULL,
    `emergency_contact_name` VARCHAR(160) NULL,
    `emergency_contact_phone` VARCHAR(40) NULL,
    `photo_key` VARCHAR(255) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `last_seen_at` DATETIME(3) NULL,
    `password_changed_at` DATETIME(3) NULL,
    `mfa_enabled` BOOLEAN NOT NULL DEFAULT false,
    `mfa_secret_enc` VARCHAR(255) NULL,
    `failed_attempts` INTEGER NOT NULL DEFAULT 0,
    `locked_until` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    INDEX `user_tenant_id_is_active_idx`(`tenant_id`, `is_active`),
    UNIQUE INDEX `user_tenant_id_username_key`(`tenant_id`, `username`),
    UNIQUE INDEX `user_tenant_id_email_key`(`tenant_id`, `email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `role` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NULL,
    `code` VARCHAR(32) NOT NULL,
    `name_en` VARCHAR(120) NOT NULL,
    `name_ms` VARCHAR(120) NULL,
    `is_system` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `role_tenant_id_code_key`(`tenant_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `permission` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(64) NOT NULL,
    `description` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `permission_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `role_permission` (
    `role_id` BIGINT UNSIGNED NOT NULL,
    `permission_id` BIGINT UNSIGNED NOT NULL,

    INDEX `role_permission_permission_id_idx`(`permission_id`),
    PRIMARY KEY (`role_id`, `permission_id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `user_role` (
    `user_id` BIGINT UNSIGNED NOT NULL,
    `role_id` BIGINT UNSIGNED NOT NULL,
    `granted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `user_role_role_id_idx`(`role_id`),
    PRIMARY KEY (`user_id`, `role_id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `user_branch` (
    `user_id` BIGINT UNSIGNED NOT NULL,
    `branch_id` BIGINT UNSIGNED NOT NULL,

    INDEX `user_branch_branch_id_idx`(`branch_id`),
    PRIMARY KEY (`user_id`, `branch_id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `user_department` (
    `user_id` BIGINT UNSIGNED NOT NULL,
    `department_id` BIGINT UNSIGNED NOT NULL,

    INDEX `user_department_department_id_idx`(`department_id`),
    PRIMARY KEY (`user_id`, `department_id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `refresh_token` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `token_hash` VARCHAR(128) NOT NULL,
    `family_id` VARCHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `replaced_by_id` BIGINT UNSIGNED NULL,
    `user_agent` VARCHAR(255) NULL,
    `ip` VARCHAR(45) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `refresh_token_token_hash_key`(`token_hash`),
    INDEX `refresh_token_user_id_revoked_at_idx`(`user_id`, `revoked_at`),
    INDEX `refresh_token_family_id_idx`(`family_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `branch` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `branch_tenant_id_code_key`(`tenant_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `department` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `description` VARCHAR(255) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `department_tenant_id_code_key`(`tenant_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `file_classification` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `department_id` BIGINT UNSIGNED NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `description` VARCHAR(120) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `file_classification_department_id_code_key`(`department_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `state` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `state_tenant_id_code_key`(`tenant_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `district` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `branch_id` BIGINT UNSIGNED NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `district_branch_id_code_key`(`branch_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `insurer` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `former_name` VARCHAR(160) NULL,
    `address_line_1` VARCHAR(160) NULL,
    `address_line_2` VARCHAR(160) NULL,
    `address_line_3` VARCHAR(160) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `insurer_tenant_id_code_key`(`tenant_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `handler` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `insurer_id` BIGINT UNSIGNED NOT NULL,
    `department_id` BIGINT UNSIGNED NULL,
    `name` VARCHAR(160) NOT NULL,
    `office_phone` VARCHAR(40) NULL,
    `mobile` VARCHAR(40) NULL,
    `email` VARCHAR(160) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `handler_insurer_id_department_id_idx`(`insurer_id`, `department_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `tat_threshold` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `insurer_id` BIGINT UNSIGNED NOT NULL,
    `file_classification_id` BIGINT UNSIGNED NOT NULL,
    `alert_days` INTEGER NOT NULL,
    `max_days` INTEGER NOT NULL,
    `effective_from` DATE NOT NULL,
    `effective_to` DATE NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `tat_threshold_tenant_id_effective_to_idx`(`tenant_id`, `effective_to`),
    UNIQUE INDEX `tat_threshold_insurer_id_file_classification_id_effective_fr_key`(`insurer_id`, `file_classification_id`, `effective_from`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `workflow_definition` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `workflow_definition_tenant_id_code_key`(`tenant_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `workflow_phase` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `workflow_definition_id` BIGINT UNSIGNED NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `name_en` VARCHAR(80) NOT NULL,
    `name_ms` VARCHAR(80) NULL,
    `sort_order` INTEGER NOT NULL,
    `is_terminal` BOOLEAN NOT NULL DEFAULT false,
    `is_archived` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `workflow_phase_workflow_definition_id_code_key`(`workflow_definition_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `workflow_transition` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `workflow_definition_id` BIGINT UNSIGNED NOT NULL,
    `action_code` VARCHAR(40) NOT NULL,
    `from_phase` VARCHAR(32) NOT NULL,
    `from_state` VARCHAR(32) NOT NULL,
    `to_phase` VARCHAR(32) NOT NULL,
    `to_state` VARCHAR(32) NOT NULL,
    `required_permission` VARCHAR(64) NOT NULL,
    `requires_comment` BOOLEAN NOT NULL DEFAULT false,
    `requires_assignee_role` VARCHAR(32) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `workflow_transition_workflow_definition_id_action_code_from__key`(`workflow_definition_id`, `action_code`, `from_phase`, `from_state`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `casefile` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `workflow_definition_id` BIGINT UNSIGNED NOT NULL,
    `phase` VARCHAR(32) NOT NULL,
    `work_state` VARCHAR(32) NOT NULL,
    `reference_no` VARCHAR(60) NULL,
    `branch_id` BIGINT UNSIGNED NULL,
    `department_id` BIGINT UNSIGNED NULL,
    `file_classification_id` BIGINT UNSIGNED NULL,
    `insurer_id` BIGINT UNSIGNED NULL,
    `handler_id` BIGINT UNSIGNED NULL,
    `claim_no` VARCHAR(60) NULL,
    `vehicle_no` VARCHAR(40) NULL,
    `vehicle_no_normalised` VARCHAR(40) NULL,
    `vehicle_model` VARCHAR(80) NULL,
    `date_of_loss` DATE NULL,
    `time_of_loss` TIME(0) NULL,
    `state_id` BIGINT UNSIGNED NULL,
    `district_id` BIGINT UNSIGNED NULL,
    `place_of_loss` VARCHAR(255) NULL,
    `postcode` VARCHAR(12) NULL,
    `insured_name` VARCHAR(160) NULL,
    `insured_nric_enc` VARCHAR(255) NULL,
    `insured_phone` VARCHAR(40) NULL,
    `insured_email` VARCHAR(160) NULL,
    `driver_name` VARCHAR(160) NULL,
    `driver_nric_enc` VARCHAR(255) NULL,
    `driver_phone` VARCHAR(40) NULL,
    `driver_email` VARCHAR(160) NULL,
    `policy_no` VARCHAR(80) NULL,
    `cover_from` DATE NULL,
    `cover_to` DATE NULL,
    `police_report_no` VARCHAR(80) NULL,
    `police_report_date` DATE NULL,
    `police_report_time` TIME(0) NULL,
    `solicitor_name` VARCHAR(160) NULL,
    `solicitor_phone` VARCHAR(40) NULL,
    `solicitor_email` VARCHAR(160) NULL,
    `counsel_name` VARCHAR(160) NULL,
    `counsel_phone` VARCHAR(40) NULL,
    `counsel_email` VARCHAR(160) NULL,
    `third_party_name` VARCHAR(160) NULL,
    `third_party_nric_enc` VARCHAR(255) NULL,
    `third_party_phone` VARCHAR(40) NULL,
    `third_party_email` VARCHAR(160) NULL,
    `third_party_vehicle_no` VARCHAR(40) NULL,
    `third_party_vehicle_model` VARCHAR(80) NULL,
    `third_party_solicitor` VARCHAR(160) NULL,
    `third_party_solicitor_email` VARCHAR(160) NULL,
    `insurer_comment` TEXT NULL,
    `received_at` DATE NULL,
    `insurer_assigned_at` DATE NULL,
    `invoiced_at` DATE NULL,
    `invoice_no` VARCHAR(100) NULL,
    `invoice_fee_note` TEXT NULL,
    `invoice_total` DECIMAL(12, 2) NULL,
    `dispatched_at` DATE NULL,
    `closed_at` DATE NULL,
    `closed_by` BIGINT UNSIGNED NULL,
    `cancelled_at` DATE NULL,
    `cancelled_by` BIGINT UNSIGNED NULL,
    `cancel_reason` VARCHAR(255) NULL,
    `is_flagged` BOOLEAN NOT NULL DEFAULT false,
    `flag_reason` VARCHAR(255) NULL,
    `legacy_file_status` VARCHAR(8) NULL,
    `legacy_case_from` VARCHAR(32) NULL,
    `created_by` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,
    `row_version` INTEGER NOT NULL DEFAULT 1,

    INDEX `casefile_tenant_id_branch_id_phase_deleted_at_idx`(`tenant_id`, `branch_id`, `phase`, `deleted_at`),
    INDEX `casefile_tenant_id_department_id_file_classification_id_phas_idx`(`tenant_id`, `department_id`, `file_classification_id`, `phase`),
    INDEX `casefile_vehicle_no_normalised_idx`(`vehicle_no_normalised`),
    INDEX `casefile_claim_no_idx`(`claim_no`),
    INDEX `casefile_tenant_id_invoiced_at_idx`(`tenant_id`, `invoiced_at`),
    INDEX `casefile_tenant_id_received_at_idx`(`tenant_id`, `received_at`),
    INDEX `casefile_tenant_id_closed_at_idx`(`tenant_id`, `closed_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `casefile_assignment` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `casefile_id` BIGINT UNSIGNED NOT NULL,
    `role_type` VARCHAR(16) NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `branch_id` BIGINT UNSIGNED NULL,
    `assigned_by` BIGINT UNSIGNED NULL,
    `assigned_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `accepted_at` DATETIME(3) NULL,
    `completed_at` DATETIME(3) NULL,
    `ended_at` DATETIME(3) NULL,
    `end_reason` VARCHAR(16) NULL,
    `active_key` VARCHAR(48) NULL,

    UNIQUE INDEX `casefile_assignment_active_key_key`(`active_key`),
    INDEX `casefile_assignment_user_id_ended_at_idx`(`user_id`, `ended_at`),
    INDEX `casefile_assignment_casefile_id_ended_at_idx`(`casefile_id`, `ended_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `casefile_event` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `casefile_id` BIGINT UNSIGNED NOT NULL,
    `event_code` VARCHAR(40) NOT NULL,
    `phase_from` VARCHAR(32) NULL,
    `phase_to` VARCHAR(32) NULL,
    `state_from` VARCHAR(32) NULL,
    `state_to` VARCHAR(32) NULL,
    `actor_user_id` BIGINT UNSIGNED NULL,
    `source` VARCHAR(16) NOT NULL DEFAULT 'API',
    `payload` JSON NULL,
    `correlation_id` VARCHAR(64) NULL,
    `occurred_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `casefile_event_casefile_id_occurred_at_idx`(`casefile_id`, `occurred_at`),
    INDEX `casefile_event_tenant_id_occurred_at_idx`(`tenant_id`, `occurred_at`),
    INDEX `casefile_event_actor_user_id_occurred_at_idx`(`actor_user_id`, `occurred_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `casefile_comment` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `casefile_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `body` TEXT NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `edited_at` DATETIME(3) NULL,
    `deleted_at` DATETIME(3) NULL,

    INDEX `casefile_comment_casefile_id_created_at_idx`(`casefile_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `document_type` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `name_en` VARCHAR(120) NOT NULL,
    `name_ms` VARCHAR(120) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `document_type_tenant_id_code_key`(`tenant_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `document` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `casefile_id` BIGINT UNSIGNED NOT NULL,
    `section_code` VARCHAR(16) NOT NULL,
    `document_type_id` BIGINT UNSIGNED NULL,
    `original_name` VARCHAR(255) NOT NULL,
    `storage_key` VARCHAR(512) NOT NULL,
    `mime_type` VARCHAR(120) NULL,
    `size_bytes` BIGINT UNSIGNED NULL,
    `sha256` VARCHAR(64) NULL,
    `uploaded_by` BIGINT UNSIGNED NULL,
    `uploaded_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `document_storage_key_key`(`storage_key`),
    INDEX `document_casefile_id_section_code_idx`(`casefile_id`, `section_code`),
    INDEX `document_sha256_idx`(`sha256`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `casefile_claim` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `casefile_id` BIGINT UNSIGNED NOT NULL,
    `adjuster_id` BIGINT UNSIGNED NOT NULL,
    `mileage` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `additional` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `sd_stamps` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `medical_report` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `police_doc` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `jpj_doc` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `misc` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `typing` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `created_by` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `casefile_claim_casefile_id_key`(`casefile_id`),
    INDEX `casefile_claim_adjuster_id_idx`(`adjuster_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `monthly_claim_group` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `adjuster_id` BIGINT UNSIGNED NOT NULL,
    `month` CHAR(7) NOT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'PRE-DRAFT',
    `branch_id` BIGINT UNSIGNED NULL,
    `activated_at` DATETIME(3) NULL,
    `submitted_at` DATETIME(3) NULL,
    `carried_from_month` CHAR(7) NULL,
    `carried_forward_at` DATETIME(3) NULL,
    `paid_at` DATETIME(3) NULL,
    `paid_amount` DECIMAL(12, 2) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `row_version` INTEGER NOT NULL DEFAULT 1,

    INDEX `monthly_claim_group_tenant_id_status_idx`(`tenant_id`, `status`),
    UNIQUE INDEX `monthly_claim_group_adjuster_id_month_key`(`adjuster_id`, `month`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `monthly_claim_line` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `group_id` BIGINT UNSIGNED NOT NULL,
    `casefile_id` BIGINT UNSIGNED NULL,
    `section` CHAR(1) NOT NULL,
    `source` VARCHAR(16) NOT NULL,
    `line_type` VARCHAR(40) NULL,
    `label` VARCHAR(160) NULL,
    `rate` DECIMAL(12, 2) NULL,
    `days` DECIMAL(6, 2) NULL,
    `amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `invoice_no` VARCHAR(100) NULL,
    `invoice_amount` DECIMAL(12, 2) NULL,
    `adj_fees` DECIMAL(12, 2) NULL,
    `place_of_loss` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `monthly_claim_line_group_id_idx`(`group_id`),
    INDEX `monthly_claim_line_casefile_id_idx`(`casefile_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `monthly_claim_note` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `group_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `body` TEXT NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `monthly_claim_note_group_id_created_at_idx`(`group_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `monthly_claim_attachment` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `group_id` BIGINT UNSIGNED NOT NULL,
    `line_id` BIGINT UNSIGNED NULL,
    `storage_key` VARCHAR(512) NOT NULL,
    `original_name` VARCHAR(255) NOT NULL,
    `mime_type` VARCHAR(120) NULL,
    `size_bytes` BIGINT UNSIGNED NULL,
    `sha256` VARCHAR(64) NULL,
    `uploaded_by` BIGINT UNSIGNED NULL,
    `uploaded_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `monthly_claim_attachment_storage_key_key`(`storage_key`),
    INDEX `monthly_claim_attachment_group_id_idx`(`group_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `payment_receipt` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `group_id` BIGINT UNSIGNED NOT NULL,
    `receipt_no` VARCHAR(60) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `paid_at` DATETIME(3) NOT NULL,
    `paid_by` BIGINT UNSIGNED NOT NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
    `cancelled_at` DATETIME(3) NULL,
    `cancel_reason` VARCHAR(255) NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `payment_receipt_receipt_no_key`(`receipt_no`),
    INDEX `payment_receipt_group_id_idx`(`group_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `legacy_claim` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `case_id` BIGINT UNSIGNED NULL,
    `adjuster_id` BIGINT UNSIGNED NULL,
    `claim_monthly_id` BIGINT UNSIGNED NULL,
    `mileage` DECIMAL(10, 2) NULL,
    `additional` DECIMAL(10, 2) NULL,
    `sd_stamps` DECIMAL(10, 2) NULL,
    `medical_report` DECIMAL(10, 2) NULL,
    `police_doc` DECIMAL(10, 2) NULL,
    `jpj_doc` DECIMAL(10, 2) NULL,
    `misc` DECIMAL(10, 2) NULL,
    `typing` DECIMAL(10, 2) NULL,
    `is_approved` TINYINT NULL,
    `is_approved_by` BIGINT UNSIGNED NULL,
    `is_approved_on` DATETIME NULL,
    `is_rejected_by` BIGINT UNSIGNED NULL,
    `is_rejected_on` DATETIME NULL,
    `is_comment` VARCHAR(255) NULL,
    `claim_type` VARCHAR(20) NULL,
    `claim_status` VARCHAR(30) NULL,
    `manager_id` BIGINT UNSIGNED NULL,
    `manager_approved_at` DATETIME NULL,
    `manager_comment` TEXT NULL,
    `payroll_manager_id` BIGINT UNSIGNED NULL,
    `payroll_approved_at` DATETIME NULL,
    `payroll_comment` TEXT NULL,
    `paid_at` DATETIME NULL,
    `paid_amount` DECIMAL(10, 2) NULL,
    `disclaimer_checked` BOOLEAN NULL,
    `invoice_no` VARCHAR(100) NULL,
    `invoice_total` DECIMAL(10, 2) NULL,
    `fee_note` TEXT NULL,
    `edited_by_id` BIGINT UNSIGNED NULL,
    `edited_at` DATETIME NULL,
    `is_duplicate` BOOLEAN NULL,
    `duplicate_of_id` BIGINT UNSIGNED NULL,
    `created_at` DATETIME NOT NULL,
    `updated_at` DATETIME NOT NULL,

    INDEX `legacy_claim_case_id_idx`(`case_id`),
    INDEX `legacy_claim_adjuster_id_idx`(`adjuster_id`),
    INDEX `legacy_claim_claim_monthly_id_idx`(`claim_monthly_id`),
    INDEX `legacy_claim_claim_status_idx`(`claim_status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `integration_batch` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `source` VARCHAR(32) NOT NULL,
    `file_name` VARCHAR(255) NOT NULL,
    `storage_key` VARCHAR(512) NOT NULL,
    `sha256` VARCHAR(64) NOT NULL,
    `received_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `row_count` INTEGER NOT NULL DEFAULT 0,
    `status` VARCHAR(16) NOT NULL DEFAULT 'RECEIVED',
    `error` TEXT NULL,

    UNIQUE INDEX `integration_batch_storage_key_key`(`storage_key`),
    INDEX `integration_batch_tenant_id_source_received_at_idx`(`tenant_id`, `source`, `received_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `integration_row` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `batch_id` BIGINT UNSIGNED NOT NULL,
    `external_case_id` VARCHAR(80) NOT NULL,
    `claim_no` VARCHAR(60) NOT NULL,
    `payload` JSON NOT NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    `error` TEXT NULL,
    `processed_at` DATETIME(3) NULL,
    `casefile_id` BIGINT UNSIGNED NULL,

    INDEX `integration_row_status_idx`(`status`),
    UNIQUE INDEX `integration_row_batch_id_external_case_id_claim_no_key`(`batch_id`, `external_case_id`, `claim_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `setting` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NULL,
    `key` VARCHAR(120) NOT NULL,
    `value` JSON NOT NULL,
    `updated_by` BIGINT UNSIGNED NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `setting_tenant_id_key_key`(`tenant_id`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `audit_event` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `actor_user_id` BIGINT UNSIGNED NULL,
    `action` VARCHAR(60) NOT NULL,
    `entity_type` VARCHAR(40) NOT NULL,
    `entity_id` BIGINT UNSIGNED NULL,
    `before` JSON NULL,
    `after` JSON NULL,
    `ip` VARCHAR(45) NULL,
    `user_agent` VARCHAR(255) NULL,
    `occurred_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_event_tenant_id_occurred_at_idx`(`tenant_id`, `occurred_at`),
    INDEX `audit_event_entity_type_entity_id_idx`(`entity_type`, `entity_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `notification` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `channel` VARCHAR(16) NOT NULL,
    `template_code` VARCHAR(60) NOT NULL,
    `payload` JSON NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'QUEUED',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `last_error` TEXT NULL,
    `scheduled_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `sent_at` DATETIME(3) NULL,
    `read_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notification_status_scheduled_at_idx`(`status`, `scheduled_at`),
    INDEX `notification_user_id_read_at_idx`(`user_id`, `read_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `job_run` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `job_code` VARCHAR(60) NOT NULL,
    `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finished_at` DATETIME(3) NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'RUNNING',
    `stats` JSON NULL,
    `error` TEXT NULL,

    INDEX `job_run_job_code_started_at_idx`(`job_code`, `started_at`),
    INDEX `job_run_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `idempotency_key` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `key` VARCHAR(80) NOT NULL,
    `endpoint` VARCHAR(160) NOT NULL,
    `user_id` BIGINT UNSIGNED NULL,
    `request_hash` VARCHAR(64) NOT NULL,
    `status_code` INTEGER NULL,
    `response` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expires_at` DATETIME(3) NOT NULL,

    INDEX `idempotency_key_expires_at_idx`(`expires_at`),
    UNIQUE INDEX `idempotency_key_key_endpoint_key`(`key`, `endpoint`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- CreateTable
CREATE TABLE `migration_issue` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `source_table` VARCHAR(64) NOT NULL,
    `source_id` VARCHAR(64) NULL,
    `issue_code` VARCHAR(32) NOT NULL,
    `detail` TEXT NULL,
    `decision` VARCHAR(32) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `migration_issue_issue_code_idx`(`issue_code`),
    INDEX `migration_issue_source_table_source_id_idx`(`source_table`, `source_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

-- AddForeignKey
ALTER TABLE `user` ADD CONSTRAINT `user_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `role` ADD CONSTRAINT `role_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `role_permission` ADD CONSTRAINT `role_permission_role_id_fkey` FOREIGN KEY (`role_id`) REFERENCES `role`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `role_permission` ADD CONSTRAINT `role_permission_permission_id_fkey` FOREIGN KEY (`permission_id`) REFERENCES `permission`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_role` ADD CONSTRAINT `user_role_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_role` ADD CONSTRAINT `user_role_role_id_fkey` FOREIGN KEY (`role_id`) REFERENCES `role`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_branch` ADD CONSTRAINT `user_branch_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_branch` ADD CONSTRAINT `user_branch_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branch`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_department` ADD CONSTRAINT `user_department_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_department` ADD CONSTRAINT `user_department_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `department`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refresh_token` ADD CONSTRAINT `refresh_token_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `branch` ADD CONSTRAINT `branch_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `department` ADD CONSTRAINT `department_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `file_classification` ADD CONSTRAINT `file_classification_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `department`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `state` ADD CONSTRAINT `state_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `district` ADD CONSTRAINT `district_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branch`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `insurer` ADD CONSTRAINT `insurer_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `handler` ADD CONSTRAINT `handler_insurer_id_fkey` FOREIGN KEY (`insurer_id`) REFERENCES `insurer`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `handler` ADD CONSTRAINT `handler_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `department`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tat_threshold` ADD CONSTRAINT `tat_threshold_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tat_threshold` ADD CONSTRAINT `tat_threshold_insurer_id_fkey` FOREIGN KEY (`insurer_id`) REFERENCES `insurer`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tat_threshold` ADD CONSTRAINT `tat_threshold_file_classification_id_fkey` FOREIGN KEY (`file_classification_id`) REFERENCES `file_classification`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `workflow_definition` ADD CONSTRAINT `workflow_definition_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `workflow_phase` ADD CONSTRAINT `workflow_phase_workflow_definition_id_fkey` FOREIGN KEY (`workflow_definition_id`) REFERENCES `workflow_definition`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `workflow_transition` ADD CONSTRAINT `workflow_transition_workflow_definition_id_fkey` FOREIGN KEY (`workflow_definition_id`) REFERENCES `workflow_definition`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `casefile` ADD CONSTRAINT `casefile_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `casefile` ADD CONSTRAINT `casefile_workflow_definition_id_fkey` FOREIGN KEY (`workflow_definition_id`) REFERENCES `workflow_definition`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `casefile` ADD CONSTRAINT `casefile_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branch`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `casefile` ADD CONSTRAINT `casefile_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `department`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `casefile` ADD CONSTRAINT `casefile_file_classification_id_fkey` FOREIGN KEY (`file_classification_id`) REFERENCES `file_classification`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `casefile` ADD CONSTRAINT `casefile_insurer_id_fkey` FOREIGN KEY (`insurer_id`) REFERENCES `insurer`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `casefile` ADD CONSTRAINT `casefile_handler_id_fkey` FOREIGN KEY (`handler_id`) REFERENCES `handler`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `casefile` ADD CONSTRAINT `casefile_state_id_fkey` FOREIGN KEY (`state_id`) REFERENCES `state`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `casefile` ADD CONSTRAINT `casefile_district_id_fkey` FOREIGN KEY (`district_id`) REFERENCES `district`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `casefile_assignment` ADD CONSTRAINT `casefile_assignment_casefile_id_fkey` FOREIGN KEY (`casefile_id`) REFERENCES `casefile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `casefile_assignment` ADD CONSTRAINT `casefile_assignment_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branch`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `casefile_event` ADD CONSTRAINT `casefile_event_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `casefile_event` ADD CONSTRAINT `casefile_event_casefile_id_fkey` FOREIGN KEY (`casefile_id`) REFERENCES `casefile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `casefile_comment` ADD CONSTRAINT `casefile_comment_casefile_id_fkey` FOREIGN KEY (`casefile_id`) REFERENCES `casefile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `document_type` ADD CONSTRAINT `document_type_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `document` ADD CONSTRAINT `document_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `document` ADD CONSTRAINT `document_casefile_id_fkey` FOREIGN KEY (`casefile_id`) REFERENCES `casefile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `document` ADD CONSTRAINT `document_document_type_id_fkey` FOREIGN KEY (`document_type_id`) REFERENCES `document_type`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `casefile_claim` ADD CONSTRAINT `casefile_claim_casefile_id_fkey` FOREIGN KEY (`casefile_id`) REFERENCES `casefile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `monthly_claim_group` ADD CONSTRAINT `monthly_claim_group_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `monthly_claim_group` ADD CONSTRAINT `monthly_claim_group_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branch`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `monthly_claim_line` ADD CONSTRAINT `monthly_claim_line_group_id_fkey` FOREIGN KEY (`group_id`) REFERENCES `monthly_claim_group`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `monthly_claim_line` ADD CONSTRAINT `monthly_claim_line_casefile_id_fkey` FOREIGN KEY (`casefile_id`) REFERENCES `casefile`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `monthly_claim_note` ADD CONSTRAINT `monthly_claim_note_group_id_fkey` FOREIGN KEY (`group_id`) REFERENCES `monthly_claim_group`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `monthly_claim_attachment` ADD CONSTRAINT `monthly_claim_attachment_group_id_fkey` FOREIGN KEY (`group_id`) REFERENCES `monthly_claim_group`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `monthly_claim_attachment` ADD CONSTRAINT `monthly_claim_attachment_line_id_fkey` FOREIGN KEY (`line_id`) REFERENCES `monthly_claim_line`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payment_receipt` ADD CONSTRAINT `payment_receipt_group_id_fkey` FOREIGN KEY (`group_id`) REFERENCES `monthly_claim_group`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `integration_batch` ADD CONSTRAINT `integration_batch_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `integration_row` ADD CONSTRAINT `integration_row_batch_id_fkey` FOREIGN KEY (`batch_id`) REFERENCES `integration_batch`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `integration_row` ADD CONSTRAINT `integration_row_casefile_id_fkey` FOREIGN KEY (`casefile_id`) REFERENCES `casefile`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `setting` ADD CONSTRAINT `setting_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_event` ADD CONSTRAINT `audit_event_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification` ADD CONSTRAINT `notification_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

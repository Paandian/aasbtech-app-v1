-- V4 claims foundation: the PRE-DRAFT/current-month group, the 1/6/9/13 stage deadlines, correction holds, the eight
-- report components on each line, shared/PENDING lineage, targeted messages and the claim-document family.
--
-- Additive only. The casefile tables and the V3 migration are untouched.

ALTER TABLE `monthly_claim_group`
    ADD COLUMN `processing_month` CHAR(7) NULL,
    ADD COLUMN `stage_due_at` DATETIME(3) NULL,
    ADD COLUMN `hold_until` DATETIME(3) NULL,
    ADD COLUMN `correction_open` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `returned_from` VARCHAR(32) NULL,
    ADD COLUMN `return_reason` TEXT NULL,
    ADD COLUMN `unlocked_by` BIGINT UNSIGNED NULL,
    ADD COLUMN `unlocked_at` DATETIME(3) NULL;

CREATE INDEX `monthly_claim_group_tenant_id_processing_month_status_idx`
    ON `monthly_claim_group`(`tenant_id`, `processing_month`, `status`);

ALTER TABLE `monthly_claim_line`
    ADD COLUMN `claim_type` VARCHAR(40) NULL,
    ADD COLUMN `file_no` VARCHAR(60) NULL,
    ADD COLUMN `vehicle_no` VARCHAR(32) NULL,
    ADD COLUMN `insurer_name` VARCHAR(120) NULL,
    ADD COLUMN `trav_mileage` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `additional` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `sd_stamps` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `medical_report` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `police_doc` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `jpj_doc` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `misc` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `typing` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `original_group_id` BIGINT UNSIGNED NULL,
    ADD COLUMN `original_line_id` BIGINT UNSIGNED NULL,
    ADD COLUMN `moved_from_group_id` BIGINT UNSIGNED NULL,
    ADD COLUMN `moved_to_group_id` BIGINT UNSIGNED NULL,
    ADD COLUMN `moved_at` DATETIME(3) NULL,
    ADD COLUMN `edit_reason` TEXT NULL,
    ADD COLUMN `edited_by` BIGINT UNSIGNED NULL,
    ADD COLUMN `edited_at` DATETIME(3) NULL;

ALTER TABLE `monthly_claim_attachment`
    ADD COLUMN `kind` VARCHAR(20) NOT NULL DEFAULT 'CLAIM_DOC',
    ADD COLUMN `category` VARCHAR(40) NULL,
    ADD COLUMN `deleted_at` DATETIME(3) NULL;

CREATE INDEX `monthly_claim_attachment_group_id_deleted_at_idx`
    ON `monthly_claim_attachment`(`group_id`, `deleted_at`);

CREATE TABLE `claim_message` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `group_id` BIGINT UNSIGNED NOT NULL,
    `from_user_id` BIGINT UNSIGNED NOT NULL,
    `to_user_id` BIGINT UNSIGNED NOT NULL,
    `section` CHAR(1) NULL,
    `line_id` BIGINT UNSIGNED NULL,
    `body` TEXT NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `read_at` DATETIME(3) NULL,
    `emailed_at` DATETIME(3) NULL,

    INDEX `claim_message_group_id_created_at_idx`(`group_id`, `created_at`),
    INDEX `claim_message_to_user_id_read_at_idx`(`to_user_id`, `read_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

ALTER TABLE `claim_message` ADD CONSTRAINT `claim_message_group_id_fkey` FOREIGN KEY (`group_id`) REFERENCES `monthly_claim_group`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

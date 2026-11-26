-- ADM-7: tenant bulletins for the sign-in board and the signed-in workspace. Audience lists are JSON arrays:
-- empty/null means everyone, a non-empty role or branch list narrows that dimension. No row is hard-deleted; admins
-- deactivate a notice instead. The window columns are nullable so a notice can be published indefinitely.
CREATE TABLE `bulletin` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `body` TEXT NOT NULL,
    `severity` VARCHAR(16) NOT NULL DEFAULT 'info',
    `audience_roles` JSON NULL,
    `audience_branch_ids` JSON NULL,
    `starts_at` DATETIME(3) NULL,
    `expires_at` DATETIME(3) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_by` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `bulletin_tenant_id_is_active_starts_at_expires_at_idx`(`tenant_id`, `is_active`, `starts_at`, `expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

ALTER TABLE `bulletin` ADD CONSTRAINT `bulletin_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

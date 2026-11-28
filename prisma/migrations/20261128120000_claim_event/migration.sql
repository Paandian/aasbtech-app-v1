-- P5-08: the monthly-claim audit trail. A group spans many casefiles, so its events live beside the group rather than
-- in `casefile_event`. The payload carries the status change, note id or receipt id, never a computed amount that could
-- go stale. `source` distinguishes API actions from the future scheduler.
CREATE TABLE `claim_event` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `tenant_id` BIGINT UNSIGNED NOT NULL,
    `group_id` BIGINT UNSIGNED NOT NULL,
    `event_code` VARCHAR(40) NOT NULL,
    `actor_user_id` BIGINT UNSIGNED NULL,
    `source` VARCHAR(16) NOT NULL DEFAULT 'API',
    `payload` JSON NULL,
    `correlation_id` VARCHAR(64) NULL,
    `occurred_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `claim_event_group_id_occurred_at_idx`(`group_id`, `occurred_at`),
    INDEX `claim_event_tenant_id_occurred_at_idx`(`tenant_id`, `occurred_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4;

ALTER TABLE `claim_event` ADD CONSTRAINT `claim_event_group_id_fkey` FOREIGN KEY (`group_id`) REFERENCES `monthly_claim_group`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Dashboard and bookkeeping filter a tenant's groups by month as well as status.
CREATE INDEX `monthly_claim_group_tenant_id_month_idx` ON `monthly_claim_group`(`tenant_id`, `month`);

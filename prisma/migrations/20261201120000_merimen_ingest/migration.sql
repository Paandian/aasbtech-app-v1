-- Merimen V4 parity: batch skip count, per-row idempotency key, claim action and an existing-casefile match warning.
-- Additive only. Existing integration rows keep NULL dedupe_key and can still be reviewed.

ALTER TABLE `integration_batch`
    ADD COLUMN `skipped_count` INTEGER NOT NULL DEFAULT 0;

ALTER TABLE `integration_row`
    ADD COLUMN `claim_action` VARCHAR(32) NOT NULL DEFAULT '',
    ADD COLUMN `dedupe_key` VARCHAR(255) NULL,
    ADD COLUMN `matched_casefile_id` BIGINT UNSIGNED NULL;

CREATE UNIQUE INDEX `integration_row_dedupe_key_key` ON `integration_row`(`dedupe_key`);
CREATE INDEX `integration_row_matched_casefile_id_idx` ON `integration_row`(`matched_casefile_id`);

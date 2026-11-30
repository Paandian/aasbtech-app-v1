-- V3's tri-state case status. Every file starts Genuine; the audited action changes it.
--
-- The owner confirmed on 2026-11-30 that the V3 flag was never used. The two migrated rows that carried
-- flag_reason = 'FRAUD' (casefiles 220194 and 220250) are treated as Genuine and cleared here, so the database does
-- not keep a mix of the old boolean and the new tri-state model.

ALTER TABLE `casefile`
    ADD COLUMN `fraud_status` VARCHAR(24) NOT NULL DEFAULT 'GENUINE' AFTER `is_flagged`;

UPDATE `casefile`
SET `fraud_status` = 'GENUINE',
    `is_flagged` = false,
    `flag_reason` = NULL;

CREATE INDEX `casefile_tenant_id_fraud_status_idx` ON `casefile`(`tenant_id`, `fraud_status`);

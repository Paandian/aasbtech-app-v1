-- V4's monthly workflow keeps its own audit. The seven V3 groups that already carried manager/payroll approval
-- metadata are preserved verbatim in a JSON archive so the historical record is not lost.
ALTER TABLE `monthly_claim_group` ADD COLUMN `legacy_approval` JSON NULL;

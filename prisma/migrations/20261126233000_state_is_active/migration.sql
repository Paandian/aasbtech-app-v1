-- ADM-2: states need the same deactivation semantics as every other master row.
-- Deactivate instead of deleting; existing casefiles keep resolving their stored `state_id`.
ALTER TABLE `state` ADD COLUMN `is_active` BOOLEAN NOT NULL DEFAULT true;

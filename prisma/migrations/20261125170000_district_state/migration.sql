-- V3 `regions.branchId` holds a STATE id, not a branch id: all 155 districts resolve to the 15 states (every Johor
-- district sits under state 1), while casefiles use branches 2..14. The column name is a V3 naming bug; the SRS repeated
-- it. Rename the column so the model tells the truth, and point the foreign key at `state`.
--
-- Rename, not drop-and-add: the values are already state ids, so no data is lost or transformed.

ALTER TABLE `district` DROP FOREIGN KEY `district_branch_id_fkey`;

ALTER TABLE `district` DROP INDEX `district_branch_id_code_key`;

ALTER TABLE `district` CHANGE COLUMN `branch_id` `state_id` BIGINT UNSIGNED NOT NULL;

CREATE UNIQUE INDEX `district_state_id_code_key` ON `district` (`state_id`, `code`);

ALTER TABLE `district`
  ADD CONSTRAINT `district_state_id_fkey`
  FOREIGN KEY (`state_id`) REFERENCES `state` (`id`)
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- ADM-5: the reviewer's note and actor belong with the integration row. `processed_at` already exists and is the review
-- instant. No row is ever hard-deleted; the batch/row history stays.
ALTER TABLE `integration_row`
  ADD COLUMN `review_comment` VARCHAR(500) NULL,
  ADD COLUMN `reviewed_by` BIGINT UNSIGNED NULL;

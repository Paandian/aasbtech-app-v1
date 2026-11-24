-- V3 registered some uploads more than once (790 filename groups, 957 rows), and the migration preserves every row.
-- Several metadata rows therefore share one physical file, so the storage key is indexed but not unique.
DROP INDEX `document_storage_key_key` ON `document`;
CREATE INDEX `document_storage_key_idx` ON `document`(`storage_key`);

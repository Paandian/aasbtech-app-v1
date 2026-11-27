-- ADM/P5: carry V3's document remark into the upload dialog and the migrated rows. The optional backfill only runs
-- when the V3 source schema is on the same MySQL server (the local ETL and the cutover rehearsal); CI and fresh
-- installs have no v3_raw, so the guarded statement is a no-op there. New ETL runs copy the column in loadDocuments.
ALTER TABLE `document`
  ADD COLUMN `remark` VARCHAR(255) NULL AFTER `sha256`;

SET @v3_documents := (
  SELECT COUNT(*) FROM information_schema.tables
  WHERE table_schema = 'v3_raw' AND table_name = 'documents'
);

SET @sql := IF(
  @v3_documents > 0,
  CONCAT(
    'UPDATE `', DATABASE(), '`.`document` d JOIN `v3_raw`.`documents` s ON s.id = d.id ',
    'SET d.remark = NULLIF(TRIM(s.Remark), '''')'
  ),
  'SELECT 1'
);

PREPARE backfill_document_remark FROM @sql;
EXECUTE backfill_document_remark;
DEALLOCATE PREPARE backfill_document_remark;

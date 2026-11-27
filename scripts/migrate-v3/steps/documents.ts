import { addIssue, qualified } from '../db.js';

import type { EtlConfig } from '../config.js';
import type { EtlConnection } from '../db.js';

type DocumentTypeRow = { id: number | bigint; name_en: string };

type DuplicateGroup = {
  name: string;
  row_count: number | bigint;
  case_count: number | bigint;
  section_count: number | bigint;
  same_case_section: number | bigint;
};

const SECTION_CODES: Readonly<Record<string, string>> = {
  1: 'INITIAL',
  2: 'ADJUSTER',
  3: 'EDITED',
  4: 'FINAL',
};

/**
 * Step 4: document metadata. One row per V3 row, except the 15 that have no casefile (the 8 blank-name rows are inside
 * that set); those are quarantined. `storage_key` is the existing flat filename, so serving a file needs no copy or
 * rename. Size and sha256 stay NULL until the manifest step reads the volume.
 */
export async function loadDocuments(connection: EtlConnection, config: EtlConfig, tenantId: number): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);
  const tz = `'${config.sourceOffset}'`;

  const types = (await connection.query<DocumentTypeRow[]>(
    `SELECT id, name_en FROM ${target('document_type')} WHERE tenant_id = ? ORDER BY id`,
    [tenantId],
  )) as DocumentTypeRow[];
  const unknownTypeId = types.find((type) => type.name_en === 'Unknown')?.id;
  if (unknownTypeId === undefined) throw new Error('document type Unknown is missing; run the seed first');

  const typeCases = types
    .filter((type) => type.name_en !== 'Unknown')
    .map((type) => `WHEN ${sqlLiteral(type.name_en)} THEN ${String(type.id)}`)
    .join(' ');

  await connection.query(
    `INSERT INTO ${target('document')} (
       id, tenant_id, casefile_id, section_code, document_type_id, original_name, storage_key,
       mime_type, size_bytes, sha256, remark, uploaded_by, uploaded_at, deleted_at
     )
     SELECT d.id, ?, d.caseId, CASE d.docStageId ${sectionCases()} ELSE 'INITIAL' END,
            CASE TRIM(d.Type) ${typeCases} ELSE ${String(unknownTypeId)} END,
            d.name, d.name, ${mimeCase('d.name')}, NULL, NULL, NULLIF(TRIM(d.Remark), ''),
            CASE WHEN d.createdBy IS NULL OR d.createdBy = 0 THEN NULL ELSE d.createdBy END,
            CONVERT_TZ(d.createdAt, ${tz}, '+00:00'), NULL
     FROM ${source('documents')} d
     WHERE d.name IS NOT NULL AND TRIM(d.name) <> ''
       AND d.caseId IS NOT NULL
       AND EXISTS (SELECT 1 FROM ${source('casefiles')} c WHERE c.id = d.caseId)
     ORDER BY d.id`,
    [tenantId],
  );

  await quarantineDocuments(connection, config);
  await flagDuplicateNames(connection, config);

  console.log('documents loaded (metadata only; sizes and hashes await the manifest)');
}

function sectionCases(): string {
  return Object.entries(SECTION_CODES)
    .map(([stage, code]) => `WHEN ${stage} THEN '${code}'`)
    .join(' ');
}

function mimeCase(column: string): string {
  return `CASE LOWER(SUBSTRING_INDEX(${column}, '.', -1))
    WHEN 'pdf' THEN 'application/pdf'
    WHEN 'doc' THEN 'application/msword'
    WHEN 'dot' THEN 'application/msword'
    WHEN 'docm' THEN 'application/vnd.ms-word.document.macroEnabled.12'
    WHEN 'docx' THEN 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    WHEN 'xls' THEN 'application/vnd.ms-excel'
    WHEN 'xlsx' THEN 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    WHEN 'jpg' THEN 'image/jpeg'
    WHEN 'jpeg' THEN 'image/jpeg'
    WHEN 'jfif' THEN 'image/jpeg'
    WHEN 'png' THEN 'image/png'
    WHEN 'bmp' THEN 'image/bmp'
    WHEN 'tif' THEN 'image/tiff'
    WHEN 'tiff' THEN 'image/tiff'
    WHEN 'gif' THEN 'image/gif'
    WHEN 'rtf' THEN 'application/rtf'
    WHEN 'zip' THEN 'application/zip'
    ELSE NULL END`;
}

function sqlLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

async function quarantineDocuments(connection: EtlConnection, config: EtlConfig): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);

  const rows = (await connection.query<
    Array<{ id: number | bigint; caseId: number | bigint | null; name: string | null }>
  >(
    `SELECT d.id, d.caseId, d.name
     FROM ${source('documents')} d
     LEFT JOIN ${source('casefiles')} c ON c.id = d.caseId
     WHERE c.id IS NULL OR d.name IS NULL OR TRIM(d.name) = ''`,
  )) as Array<{ id: number | bigint; caseId: number | bigint | null; name: string | null }>;

  for (const row of rows) {
    const blank = row.name === null || row.name.trim() === '';
    await addIssue(connection, target, {
      sourceTable: 'documents',
      sourceId: String(row.id),
      code: blank ? 'NULL_REQUIRED' : 'MISSING_REFERENCE',
      detail: blank
        ? `No filename${row.caseId === null ? ' and no casefile' : ''}; not imported.`
        : `Casefile ${String(row.caseId)} no longer exists; not imported.`,
      decision: 'QUARANTINE',
    });
  }
}

/** 790 filename groups (957 rows) share a physical file. Every valid row is kept; each group is recorded once. */
async function flagDuplicateNames(connection: EtlConnection, config: EtlConfig): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);

  const groups = (await connection.query<DuplicateGroup[]>(
    `SELECT name,
            COUNT(*) AS row_count,
            COUNT(DISTINCT caseId) AS case_count,
            COUNT(DISTINCT docStageId) AS section_count,
            CASE WHEN COUNT(DISTINCT caseId) = 1 AND COUNT(DISTINCT docStageId) = 1 THEN 1 ELSE 0 END AS same_case_section
     FROM ${source('documents')}
     WHERE name IS NOT NULL AND TRIM(name) <> '' AND caseId IS NOT NULL
     GROUP BY name
     HAVING COUNT(*) > 1
     ORDER BY name`,
  )) as DuplicateGroup[];

  for (const group of groups) {
    await addIssue(connection, target, {
      sourceTable: 'documents',
      sourceId: group.name.slice(0, 64),
      code: 'DUPLICATE',
      detail: `${String(group.row_count)} rows share one file (${String(group.case_count)} casefile(s), ${String(group.section_count)} section(s), same case+section=${String(group.same_case_section)}). All rows kept.`,
      decision: 'PRESERVE',
    });
  }
}

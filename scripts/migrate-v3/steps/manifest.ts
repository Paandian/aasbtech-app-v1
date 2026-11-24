import { createReadStream, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';

import { addIssue, qualified, scalar } from '../db.js';

import type { EtlConfig } from '../config.js';
import type { EtlConnection } from '../db.js';

export type ManifestStats = {
  manifestPath: string;
  hashFile: string | null;
  files: number;
  duplicatePaths: number;
  malformedLines: number;
  documentKeys: number;
  matchedKeys: number;
  missingFiles: number;
  missingRows: number;
  orphanFiles: number;
  sizedRows: number;
  totalRows: number;
  hashedFiles: number;
  hashedKeys: number;
};

const BATCH_ROWS = 1000;
const ISSUE_BATCH = 500;

/**
 * Step 8: reconcile the V3 document rows with the files on disk.
 *
 * The manifest is `find docs -type f -printf '%P\t%s\n'`; paths are relative to the docs root and match
 * `document.storage_key`. It is streamed into a temporary table so the update is one join, not 193k statements. The
 * hash file is optional and may arrive hours later; when present it fills `sha256`.
 *
 * Skipped cleanly when the manifest is absent, so a developer without the 149 GB volume can still run the ETL.
 */
export async function loadManifest(connection: EtlConnection, config: EtlConfig): Promise<ManifestStats | null> {
  const manifestPath = resolveExisting(config.manifestPath, 'data/docs-manifest.tsv.gz', 'data/docs-manifest.tsv');
  if (manifestPath === null) {
    console.warn(`manifest not found at ${config.manifestPath}; G7 skipped`);
    return null;
  }
  const hashFile = resolveExisting(config.sha256Path, 'data/docs-sha256.txt.gz', 'data/docs-sha256.txt');

  const target = (table: string) => qualified(config.targetSchema, table);

  await connection.query('DROP TEMPORARY TABLE IF EXISTS `_v3_manifest`');
  await connection.query('DROP TEMPORARY TABLE IF EXISTS `_v3_hashes`');
  await connection.query(
    `CREATE TEMPORARY TABLE \`_v3_manifest\` (
       path VARCHAR(512) NOT NULL,
       size_bytes BIGINT UNSIGNED NOT NULL,
       sha256 CHAR(64) NULL,
       PRIMARY KEY (path)
     ) ENGINE=InnoDB`,
  );

  let files = 0;
  let malformedLines = 0;
  let pending: Array<[string, bigint]> = [];
  const flushManifest = async (): Promise<void> => {
    if (pending.length === 0) return;
    await connection.batch('INSERT IGNORE INTO `_v3_manifest` (path, size_bytes) VALUES (?, ?)', pending);
    pending = [];
  };

  await forEachLine(manifestPath, async (line) => {
    const tab = line.indexOf('\t');
    if (tab <= 0) {
      malformedLines += 1;
      return;
    }
    const path = line.slice(0, tab);
    const size = line.slice(tab + 1).trim();
    if (!/^\d+$/.test(size)) {
      malformedLines += 1;
      return;
    }
    pending.push([path, BigInt(size)]);
    files += 1;
    if (pending.length >= BATCH_ROWS) await flushManifest();
  });
  await flushManifest();

  const tableFiles = await scalar(connection, 'SELECT COUNT(*) AS value FROM `_v3_manifest`');
  const duplicatePaths = files - tableFiles;

  let hashedFiles = 0;
  if (hashFile !== null) {
    await connection.query(
      `CREATE TEMPORARY TABLE \`_v3_hashes\` (
         path VARCHAR(512) NOT NULL,
         sha256 CHAR(64) NOT NULL,
         PRIMARY KEY (path)
       ) ENGINE=InnoDB`,
    );

    let hashes: Array<[string, string]> = [];
    const flushHashes = async (): Promise<void> => {
      if (hashes.length === 0) return;
      await connection.batch('INSERT IGNORE INTO `_v3_hashes` (path, sha256) VALUES (?, ?)', hashes);
      hashes = [];
    };

    await forEachLine(hashFile, async (line) => {
      const match = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line.trim());
      if (!match) return;
      const path = normalizeHashPath(match[2] ?? '');
      hashes.push([path, (match[1] ?? '').toLowerCase()]);
      hashedFiles += 1;
      if (hashes.length >= BATCH_ROWS) await flushHashes();
    });
    await flushHashes();

    await connection.query('UPDATE `_v3_manifest` m JOIN `_v3_hashes` h ON h.path = m.path SET m.sha256 = h.sha256');
  }

  await connection.query(
    `UPDATE ${target('document')} d
     JOIN \`_v3_manifest\` m ON m.path = d.storage_key
     SET d.size_bytes = m.size_bytes, d.sha256 = COALESCE(m.sha256, d.sha256)`,
  );

  const documentKeys = await scalar(
    connection,
    `SELECT COUNT(DISTINCT storage_key) AS value FROM ${target('document')}`,
  );
  const matchedKeys = await scalar(
    connection,
    `SELECT COUNT(DISTINCT d.storage_key) AS value FROM ${target('document')} d
     JOIN \`_v3_manifest\` m ON m.path = d.storage_key`,
  );
  const missingFiles = await scalar(
    connection,
    `SELECT COUNT(DISTINCT d.storage_key) AS value FROM ${target('document')} d
     LEFT JOIN \`_v3_manifest\` m ON m.path = d.storage_key WHERE m.path IS NULL`,
  );
  const missingRows = await scalar(
    connection,
    `SELECT COUNT(*) AS value FROM ${target('document')} d
     LEFT JOIN \`_v3_manifest\` m ON m.path = d.storage_key WHERE m.path IS NULL`,
  );
  const orphanFiles = await scalar(
    connection,
    `SELECT COUNT(*) AS value FROM \`_v3_manifest\` m
     LEFT JOIN (SELECT DISTINCT storage_key FROM ${target('document')}) d ON d.storage_key = m.path
     WHERE d.storage_key IS NULL`,
  );
  const sizedRows = await scalar(
    connection,
    `SELECT COUNT(*) AS value FROM ${target('document')} WHERE size_bytes IS NOT NULL`,
  );
  const totalRows = await scalar(connection, `SELECT COUNT(*) AS value FROM ${target('document')}`);
  const hashedKeys = await scalar(
    connection,
    `SELECT COUNT(DISTINCT storage_key) AS value FROM ${target('document')} WHERE sha256 IS NOT NULL`,
  );

  await flagManifestIssues(connection, target, duplicatePaths, malformedLines);
  await insertIssueBatch(
    connection,
    target('migration_issue'),
    (
      (await connection.query<Array<{ path: string; size_bytes: number | bigint }>>(
        `SELECT m.path, m.size_bytes FROM \`_v3_manifest\` m
         LEFT JOIN (SELECT DISTINCT storage_key FROM ${target('document')}) d ON d.storage_key = m.path
         WHERE d.storage_key IS NULL
         ORDER BY m.path`,
      )) as Array<{ path: string; size_bytes: number | bigint }>
    ).map(
      (row) =>
        [
          'documents',
          row.path.slice(0, 64),
          'ORPHAN_FILE',
          `File ${row.path} (${String(row.size_bytes)} bytes) has no document row.`,
          'REVIEW',
        ] as const,
    ),
  );
  await insertIssueBatch(
    connection,
    target('migration_issue'),
    (
      (await connection.query<Array<{ path: string; row_count: number | bigint }>>(
        `SELECT d.storage_key AS path, COUNT(*) AS row_count
         FROM ${target('document')} d
         LEFT JOIN \`_v3_manifest\` m ON m.path = d.storage_key
         WHERE m.path IS NULL
         GROUP BY d.storage_key
         ORDER BY d.storage_key`,
      )) as Array<{ path: string; row_count: number | bigint }>
    ).map(
      (row) =>
        [
          'documents',
          row.path.slice(0, 64),
          'MISSING_FILE',
          `Document key ${row.path} has ${String(row.row_count)} metadata row(s) but no file in the manifest; kept as a flagged broken link (owner-approved 2026-11-25).`,
          'BROKEN_LINK',
        ] as const,
    ),
  );

  await connection.query('DROP TEMPORARY TABLE IF EXISTS `_v3_hashes`');
  await connection.query('DROP TEMPORARY TABLE IF EXISTS `_v3_manifest`');

  console.log(
    `manifest: ${String(files)} files, ${String(documentKeys)} document keys, ${String(matchedKeys)} matched, ` +
      `${String(missingFiles)} missing, ${String(orphanFiles)} orphan` +
      (hashFile === null ? ' (no hash file yet)' : `, ${String(hashedFiles)} hashes`),
  );

  return {
    manifestPath,
    hashFile,
    files,
    duplicatePaths,
    malformedLines,
    documentKeys,
    matchedKeys,
    missingFiles,
    missingRows,
    orphanFiles,
    sizedRows,
    totalRows,
    hashedFiles,
    hashedKeys,
  };
}

function resolveExisting(...candidates: Array<string | null>): string | null {
  for (const candidate of candidates) {
    if (candidate !== null && candidate.length > 0 && existsSync(candidate)) return candidate;
  }
  return null;
}

/** `sha256sum` was run over `docs`, and some tools prefix `./`; the manifest path has neither. */
function normalizeHashPath(path: string): string {
  return path.replace(/^\.\//, '').replace(/^docs\//, '');
}

async function forEachLine(path: string, onLine: (line: string) => Promise<void>): Promise<void> {
  const raw = createReadStream(path);
  const input = path.endsWith('.gz') ? raw.pipe(createGunzip()) : raw;
  const lines = createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) {
    await onLine(line.replace(/\r$/, ''));
  }
}

async function flagManifestIssues(
  connection: EtlConnection,
  target: (table: string) => string,
  duplicatePaths: number,
  malformedLines: number,
): Promise<void> {
  if (duplicatePaths > 0) {
    await addIssue(connection, target, {
      sourceTable: 'documents',
      sourceId: null,
      code: 'DUPLICATE',
      detail: `${String(duplicatePaths)} duplicate paths in the manifest; the first size was kept.`,
      decision: 'REVIEW',
    });
  }
  if (malformedLines > 0) {
    await addIssue(connection, target, {
      sourceTable: 'documents',
      sourceId: null,
      code: 'INVALID_FORMAT',
      detail: `${String(malformedLines)} manifest lines were not path<TAB>size and were ignored.`,
      decision: 'REVIEW',
    });
  }
}

async function insertIssueBatch(
  connection: EtlConnection,
  table: string,
  rows: ReadonlyArray<readonly [string, string | null, string, string, string]>,
): Promise<void> {
  for (let index = 0; index < rows.length; index += ISSUE_BATCH) {
    await connection.batch(
      `INSERT INTO ${table} (source_table, source_id, issue_code, detail, decision) VALUES (?, ?, ?, ?, ?)`,
      rows.slice(index, index + ISSUE_BATCH),
    );
  }
}

import { writeFileSync } from 'node:fs';

import { loadEtlConfig } from './config.js';
import { createEtlPool } from './db.js';
import { CLASSIFICATION_ORDER, isUnique, loadOrphanReport, type OrphanFile } from './orphans.js';

/**
 * Orphan-file reconciliation report (P4-02). Reads the ORPHAN_FILE issues the manifest step recorded, joins them to the
 * SHA-256 list and the hashes already migrated, and proposes a decision per file.
 *
 *   pnpm report:orphans
 *
 * Writes to `data/` (gitignored, contains production file names):
 *   orphan-files-<date>.csv            every orphan with its classification
 *   orphan-unique-files-<date>.txt     the unique ones, one name per line — input for zip-orphans.sh
 *   orphan-unique-sha256-<date>.txt    `sha256sum` format for that same set
 *   orphan-2025-plus-<date>.txt        unique files from 2025 onward (client retention conversation)
 *
 * It never modifies the database or the files.
 */

const config = loadEtlConfig();
const pool = createEtlPool(config);

const rows = await loadOrphanReport(pool, 'data/docs-sha256.txt');
await pool.end();

rows.sort(
  (a: OrphanFile, b: OrphanFile) =>
    CLASSIFICATION_ORDER.indexOf(a.classification) - CLASSIFICATION_ORDER.indexOf(b.classification) ||
    b.year.localeCompare(a.year) ||
    b.size - a.size,
);

const stamp = new Date().toISOString().slice(0, 10).replaceAll('-', '');
const unique = rows.filter(isUnique);
const retained = unique.filter((row) => row.recommendation === 'REVIEW_RETAIN');

const csvField = (value: string | number): string =>
  /[",\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value);

const csv = [
  'file,size_bytes,upload_year,classification,recommendation,duplicate_of_document_id,sha256',
  ...rows.map((row) =>
    [row.file, row.size, row.year, row.classification, row.recommendation, row.duplicate_of, row.hash]
      .map(csvField)
      .join(','),
  ),
].join('\n');

writeFileSync(`data/orphan-files-${stamp}.csv`, `${csv}\n`, 'utf8');
writeFileSync(`data/orphan-unique-files-${stamp}.txt`, `${unique.map((row) => row.file).join('\n')}\n`, 'utf8');
writeFileSync(
  `data/orphan-unique-sha256-${stamp}.txt`,
  `${unique.map((row) => `${row.hash}  ${row.file}`).join('\n')}\n`,
  'utf8',
);
writeFileSync(`data/orphan-2025-plus-${stamp}.txt`, `${retained.map((row) => row.file).join('\n')}\n`, 'utf8');

const mb = (bytes: number): string => (bytes / 1024 / 1024).toFixed(1);
const total = (list: OrphanFile[]): number => list.reduce((sum, row) => sum + row.size, 0);
const group = (classification: string): OrphanFile[] => rows.filter((row) => row.classification === classification);

console.log(`\n${rows.length} orphan files · ${mb(total(rows))} MB\n`);
for (const classification of CLASSIFICATION_ORDER) {
  const list = group(classification);
  console.log(`  ${classification.padEnd(18)} ${String(list.length).padStart(5)}  ${mb(total(list)).padStart(8)} MB`);
}

const years = new Map<string, { all: number; unique: number }>();
for (const row of rows) {
  const entry = years.get(row.year) ?? { all: 0, unique: 0 };
  entry.all += 1;
  if (isUnique(row)) entry.unique += 1;
  years.set(row.year, entry);
}

console.log('\nby upload year            unique / total');
for (const [year, entry] of [...years.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  console.log(`  ${year.padEnd(8)} ${String(entry.unique).padStart(12)} / ${String(entry.all).padStart(5)}`);
}

console.log(
  `\nunique: ${unique.length} files, ${mb(total(unique))} MB — of which 2025+ (client may retain): ${retained.length} files, ${mb(
    total(retained),
  )} MB`,
);
console.log(`\nreport      data/orphan-files-${stamp}.csv`);
console.log(`zip input   data/orphan-unique-files-${stamp}.txt`);
console.log(`checksums   data/orphan-unique-sha256-${stamp}.txt`);
console.log(`2025+ list  data/orphan-2025-plus-${stamp}.txt\n`);

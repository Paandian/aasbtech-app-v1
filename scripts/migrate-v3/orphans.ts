import { readFileSync } from 'node:fs';

import type { EtlPool } from './db.js';

/**
 * Shared classification for the orphan-file reconciliation (P4-02).
 *
 * An orphan is a file on the V3 volume with no `documents` row. Most of them are artefacts of the V3 upload naming bug:
 * the same bytes were uploaded again under a new `file-<epoch>` name. Comparing content hashes turns 2,015 filenames into
 * three decisions.
 */

const JUNK = /^(thumbs\.db|desktop\.ini|\.ds_store|\.dsstore)$/i;
const EPOCH_IN_NAME = /(?:^|[-_ ])(1[5-9]\d{11})(?:[-_ ]\d+)?(?=\.)/;

export type OrphanClassification = 'JUNK' | 'DUPLICATE_CONTENT' | 'UNIQUE_LARGE' | 'UNIQUE_SMALL' | 'NO_HASH';

export type OrphanFile = {
  file: string;
  size: number;
  /** Upload year parsed from the `file-<epoch>` name, or 'unknown'. */
  year: string;
  hash: string;
  classification: OrphanClassification;
  /** Document id whose content is byte-identical, when classification is DUPLICATE_CONTENT. */
  duplicate_of: string;
  /** Owner-facing hint: from 2025 the client may want the file retained; earlier ones are archive candidates. */
  recommendation: 'REVIEW_RETAIN' | 'ARCHIVE';
};

type Issue = { source_id: string; detail: string };

/** `sha256sum` output uses two spaces; some producers prefix the path with `*`. */
export function readSha256File(path: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const match = /^([0-9a-f]{64})\s+\*?docs\/(.+)$/.exec(line.trim());
    if (match?.[1] && match[2]) map.set(match[2], match[1]);
  }
  return map;
}

export async function loadOrphanReport(pool: EtlPool, sha256Path: string): Promise<OrphanFile[]> {
  const issues = await pool.query<Issue[]>(
    `SELECT source_id, detail FROM migration_issue WHERE issue_code = 'ORPHAN_FILE'`,
  );

  const migratedByHash = new Map<string, string>();
  for (const row of await pool.query<Array<{ sha256: string; id: string }>>(
    `SELECT sha256, MIN(id) AS id FROM document WHERE sha256 IS NOT NULL GROUP BY sha256`,
  )) {
    migratedByHash.set(row.sha256, String(row.id));
  }

  const hashes = readSha256File(sha256Path);

  return issues.map((issue) => {
    const size = Number(/\((\d+) bytes\)/.exec(issue.detail)?.[1] ?? 0);
    const hash = hashes.get(issue.source_id) ?? '';
    const epoch = EPOCH_IN_NAME.exec(issue.source_id)?.[1];
    const year = epoch ? String(new Date(Number(epoch)).getUTCFullYear()) : 'unknown';
    const duplicateOf = hash ? (migratedByHash.get(hash) ?? '') : '';

    let classification: OrphanClassification;
    if (JUNK.test(issue.source_id) || size === 0 || issue.source_id.includes('~$')) classification = 'JUNK';
    else if (!hash) classification = 'NO_HASH';
    else if (duplicateOf) classification = 'DUPLICATE_CONTENT';
    else if (size >= 100_000) classification = 'UNIQUE_LARGE';
    else classification = 'UNIQUE_SMALL';

    return {
      file: issue.source_id,
      size,
      year,
      hash,
      classification,
      duplicate_of: duplicateOf,
      recommendation: Number(year) >= 2025 ? 'REVIEW_RETAIN' : 'ARCHIVE',
    };
  });
}

export const CLASSIFICATION_ORDER: OrphanClassification[] = [
  'DUPLICATE_CONTENT',
  'UNIQUE_LARGE',
  'UNIQUE_SMALL',
  'NO_HASH',
  'JUNK',
];

export function isUnique(row: OrphanFile): boolean {
  return row.classification === 'UNIQUE_LARGE' || row.classification === 'UNIQUE_SMALL';
}

import { loadEtlConfig } from './config.js';
import { createEtlPool } from './db.js';
import { isUnique, loadOrphanReport } from './orphans.js';

/**
 * Records the owner's decision for every orphan file (P4-02 / P4-15), so the quarantine is closed in data rather than in
 * a conversation.
 *
 *   pnpm decide:orphans            # dry run: prints what would change
 *   pnpm decide:orphans -- --yes   # apply
 *
 * Decisions:
 *   DUPLICATE_OF_MIGRATED  content already migrated under another name — nothing is lost, nothing is imported
 *   IGNORED_JUNK           test/system file, not a claim document
 *   UNATTRIBUTED           unique content with no reliable casefile link — kept on disk, listed for the owner, not imported
 *
 * Idempotent: a second run changes nothing.
 */

const config = loadEtlConfig();
const apply = process.argv.includes('--yes');

const pool = createEtlPool(config);
const rows = await loadOrphanReport(pool, 'data/docs-sha256.txt');

const decisions = new Map<string, string[]>([
  ['DUPLICATE_OF_MIGRATED', rows.filter((row) => row.classification === 'DUPLICATE_CONTENT').map((row) => row.file)],
  ['IGNORED_JUNK', rows.filter((row) => row.classification === 'JUNK').map((row) => row.file)],
  ['UNATTRIBUTED', rows.filter(isUnique).map((row) => row.file)],
]);

const classified = [...decisions.values()].reduce((sum, list) => sum + list.length, 0);
if (classified !== rows.length) {
  throw new Error(`${rows.length - classified} orphan file(s) have no decision; check orphans.ts`);
}

for (const [decision, files] of decisions) {
  console.log(`  ${decision.padEnd(22)} ${String(files.length).padStart(5)}`);
}

if (!apply) {
  console.log('\ndry run — re-run with `pnpm decide:orphans -- --yes` to record these decisions\n');
  await pool.end();
  process.exit(0);
}

let changed = 0;
for (const [decision, files] of decisions) {
  for (let index = 0; index < files.length; index += 500) {
    const chunk = files.slice(index, index + 500);
    const placeholders = chunk.map(() => '?').join(',');
    const result = await pool.query(
      `UPDATE migration_issue
          SET decision = ?
        WHERE issue_code = 'ORPHAN_FILE'
          AND source_id IN (${placeholders})
          AND (decision IS NULL OR decision <> ?)`,
      [decision, ...chunk, decision],
    );
    changed += Number(result.affectedRows ?? 0);
  }
}

const byDecision = await pool.query<Array<{ decision: string | null; n: string }>>(
  `SELECT decision, COUNT(*) AS n FROM migration_issue WHERE issue_code = 'ORPHAN_FILE' GROUP BY decision ORDER BY decision`,
);
await pool.end();

console.log(`\nrecorded: ${changed} row(s) changed`);
for (const row of byDecision) {
  console.log(`  ${(row.decision ?? '(none)').padEnd(22)} ${String(row.n).padStart(5)}`);
}
console.log('');

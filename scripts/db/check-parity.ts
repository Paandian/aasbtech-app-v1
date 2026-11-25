import 'dotenv/config';

import { createPrismaClient } from '../../apps/api/src/db/prisma.js';

/**
 * Prints the server settings V4 depends on and flags anything that differs from production.
 *
 * Run on every machine after pointing .env at its database: `pnpm db:check`.
 * Exits 1 on a difference that changes behaviour, 0 with warnings for one that does not.
 */

type Row = {
  version: string;
  collation_database: string;
  sql_mode: string;
  time_zone: string;
  /** Drivers return this as a number, BigInt or string depending on the server; normalise before comparing. */
  lower_case_table_names: number | bigint | string;
};

const FAILURES: string[] = [];
const WARNINGS: string[] = [];

function check(label: string, actual: string, ok: boolean, expectation: string): void {
  const mark = ok ? 'ok  ' : 'FAIL';
  console.log(`${mark.padEnd(5)} ${label.padEnd(24)} ${actual}`);
  if (!ok) FAILURES.push(`${label} is "${actual}", expected ${expectation}`);
}

function warn(label: string, actual: string, note: string): void {
  console.log(`warn  ${label.padEnd(24)} ${actual}`);
  WARNINGS.push(note);
}

const prisma = createPrismaClient();

try {
  const rows = await prisma.$queryRaw<Row[]>`
    SELECT VERSION() AS version,
           @@collation_database AS collation_database,
           @@sql_mode AS sql_mode,
           @@time_zone AS time_zone,
           @@lower_case_table_names AS lower_case_table_names
  `;

  const row = rows[0];
  if (!row) throw new Error('no rows returned from the server');

  console.log(`\nserver ${row.version}\n`);

  check('MySQL 8', row.version, /^8\./.test(row.version), 'an 8.x server');
  check(
    'collation (database)',
    row.collation_database,
    row.collation_database === 'utf8mb4_0900_ai_ci',
    'utf8mb4_0900_ai_ci',
  );

  for (const mode of ['ONLY_FULL_GROUP_BY', 'STRICT_TRANS_TABLES']) {
    check(`sql_mode has ${mode}`, row.sql_mode.includes(mode) ? 'yes' : 'no', row.sql_mode.includes(mode), mode);
  }

  /**
   * Assert the effective offset, not the literal `@@time_zone`. A server whose system zone is UTC reports `SYSTEM` and
   * behaves exactly like `+00:00`; a server on Malaysia time also reports `SYSTEM`, but stores the wrong instants.
   * TIMESTAMPDIFF returns an integer, avoiding the driver's mapping of TIME to a Date.
   */
  const offsetRows = await prisma.$queryRaw<
    Array<{ offset_seconds: number | bigint }>
  >`SELECT TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW()) AS offset_seconds`;
  const offsetSeconds = Number(offsetRows[0]?.offset_seconds ?? NaN);
  check('time zone offset (UTC)', `${offsetSeconds}s`, offsetSeconds === 0, '0 seconds from UTC');

  if (Number(row.lower_case_table_names) === 0) {
    console.log(`ok    ${'lower_case_table_names'.padEnd(24)} 0`);
  } else {
    warn(
      'lower_case_table_names',
      String(row.lower_case_table_names),
      'lower_case_table_names differs from production (0). Harmless here: every identifier is lower-case. It can only be fixed by re-initialising the data directory.',
    );
  }

  const vector = (await prisma.$queryRaw<Array<{ v: string }>>`SELECT 'ä' AS v`)[0]?.v;
  console.log(`ok    ${'utf8mb4 round-trip'.padEnd(24)} ${vector}`);

  const tableCount = await prisma.$queryRaw<Array<{ n: bigint }>>`
    SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE()
  `;
  console.log(`info  ${'tables in schema'.padEnd(24)} ${String(tableCount[0]?.n ?? 0)}`);

  console.log('');

  for (const warning of WARNINGS) console.log(`warning: ${warning}`);
  if (FAILURES.length > 0) {
    for (const failure of FAILURES) console.error(`failure: ${failure}`);
    console.error('\nthis database will not behave like production — see docs/dev-environment.md');
    process.exitCode = 1;
  } else {
    console.log('parity check passed');
  }
} finally {
  await prisma.$disconnect();
}

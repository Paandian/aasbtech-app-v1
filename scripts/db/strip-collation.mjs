// Strip the hard-coded table collation from generated migrations.
//
// Prisma always writes `DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci` for MySQL, which does not match
// production (utf8mb4_0900_ai_ci). Leaving it in place means V4 tables use a different collation from the V3 schema,
// and cross-schema `INSERT … SELECT` / comparison queries during the ETL can fail with "illegal mix of collations".
//
// Removing the COLLATE clause lets every table inherit the server's default for utf8mb4 — 0900_ai_ci on the Docker
// dev server and on production, and MariaDB's own default if a MariaDB server is ever used. Idempotent: running it
// twice changes nothing.
//
// Usage: node scripts/db/strip-collation.mjs [migration.sql]
// Without an argument it walks prisma/migrations and fixes every migration.sql.

import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pattern = / COLLATE utf8mb4_unicode_ci/gi;

function strip(file) {
  const before = readFileSync(file, 'utf8');
  const after = before.replace(pattern, '');
  if (after === before) return false;
  writeFileSync(file, after, 'utf8');
  return true;
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (entry === 'migration.sql') out.push(full);
  }
  return out;
}

const explicit = process.argv[2];
const files = explicit ? [explicit] : walk(join(repoRoot, 'prisma', 'migrations'));

let changed = 0;
for (const file of files) {
  const relative = file.replace(`${repoRoot}\\`, '').replace(`${repoRoot}/`, '');
  if (strip(file)) {
    console.log(`stripped collation: ${relative}`);
    changed += 1;
  }
}

console.log(
  changed === 0 ? 'nothing to do — no hard-coded collation found' : `${changed} migration file(s) normalised`,
);

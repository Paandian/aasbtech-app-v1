import { spawnSync } from 'node:child_process';

import mariadb from 'mariadb';

import { poolConfigFromUrl } from '../../apps/api/src/db/connection.js';

import { loadEtlConfig } from './config.js';

/**
 * Destructive: drops and recreates the ETL target schema, applies the V4 migrations and seeds reference data without the
 * development admin (so the migrated V3 accounts are the only logins). The source schema (`v3_raw`) is never touched.
 *
 *   pnpm migrate-v3:reset -- --yes
 */
const config = loadEtlConfig();

if (!process.argv.includes('--yes')) {
  console.error(`This will drop and recreate \`${config.targetSchema}\`. Re-run with --yes to continue.`);
  process.exit(1);
}

const admin = mariadb.createPool({
  ...poolConfigFromUrl(config.databaseUrl),
  database: 'mysql',
  dateStrings: true,
});

try {
  await admin.query(`DROP DATABASE IF EXISTS \`${config.targetSchema}\``);
  await admin.query(`CREATE DATABASE \`${config.targetSchema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
  console.log(`recreated ${config.targetSchema}`);
} finally {
  await admin.end();
}

const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
const childEnv = {
  ...process.env,
  DATABASE_URL: config.databaseUrl,
  // Empty strings are deliberate: dotenv will not override them, and the seed treats them as "no admin".
  SEED_ADMIN_EMAIL: '',
  SEED_ADMIN_USERNAME: '',
  SEED_ADMIN_PASSWORD: '',
};

function run(args: readonly string[]): void {
  const result = spawnSync(pnpm, args, {
    stdio: 'inherit',
    env: childEnv,
    shell: process.platform === 'win32',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`pnpm ${args.join(' ')} failed with exit code ${String(result.status)}`);
}

console.log('applying migrations...');
run(['exec', 'prisma', 'migrate', 'deploy']);
console.log('seeding reference data (no admin)...');
run(['db:seed']);
console.log(`target ${config.targetSchema} is ready; source ${config.sourceSchema} untouched`);

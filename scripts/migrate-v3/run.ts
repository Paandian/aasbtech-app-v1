import { loadEtlConfig } from './config.js';
import { createEtlPool, qualified, scalar, withTransaction } from './db.js';
import { runGates } from './gates.js';
import { loadReferenceData } from './steps/reference.js';
import { loadUsers } from './steps/users.js';

/**
 * Loads the reference/master data and users from `V3_RAW_SCHEMA` into the database in `DATABASE_URL`.
 * The target must be freshly reset (`pnpm migrate-v3:reset -- --yes`) so ids can be preserved.
 */
async function main(): Promise<void> {
  const config = loadEtlConfig();
  const pool = createEtlPool(config);
  const target = (table: string) => qualified(config.targetSchema, table);

  try {
    const existingUsers = await scalar(pool, `SELECT COUNT(*) AS value FROM ${target('user')}`);
    if (existingUsers > 0) {
      throw new Error(`target ${config.targetSchema} already has users; run pnpm migrate-v3:reset -- --yes first`);
    }

    const tenantId = await scalar(pool, `SELECT id AS value FROM ${target('tenant')} WHERE code = 'AASB' LIMIT 1`);
    if (!tenantId) throw new Error('tenant AASB is missing; run the reset/seed first');

    console.log(`source ${config.sourceSchema} -> target ${config.targetSchema} (tenant ${String(tenantId)})`);

    await withTransaction(pool, async (connection) => {
      await loadReferenceData(connection, config, tenantId);
      await loadUsers(connection, config, tenantId);
    });

    await runGates(pool, config, tenantId);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});

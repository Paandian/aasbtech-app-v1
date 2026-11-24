import { loadEtlConfig } from './config.js';
import { createEtlPool, qualified, scalar, withTransaction } from './db.js';
import { runGates } from './gates.js';
import { loadCasefiles } from './steps/casefiles.js';
import { loadClaims } from './steps/claims.js';
import { loadDocuments } from './steps/documents.js';
import { loadManifest } from './steps/manifest.js';
import { loadMerimen } from './steps/merimen.js';
import { loadReferenceData } from './steps/reference.js';
import { loadSettings } from './steps/settings.js';
import { loadUsers } from './steps/users.js';

import type { ManifestStats } from './steps/manifest.js';

/**
 * Loads the reference/master data, users, casefiles, assignments and the event timeline from `V3_RAW_SCHEMA` into the
 * database in `DATABASE_URL`. The target must be freshly reset (`pnpm migrate-v3:reset -- --yes`) so ids are preserved.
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

    const workflowDefinitionId = await scalar(
      pool,
      `SELECT id AS value FROM ${target('workflow_definition')} WHERE tenant_id = ? AND code = 'BI' LIMIT 1`,
      [tenantId],
    );
    if (!workflowDefinitionId) throw new Error('workflow definition BI is missing; run the reset/seed first');

    console.log(`source ${config.sourceSchema} -> target ${config.targetSchema} (tenant ${String(tenantId)})`);

    let expectedEvents: Record<string, number> = {};
    let manifest: ManifestStats | null = null;
    await withTransaction(pool, async (connection) => {
      await loadReferenceData(connection, config, tenantId);
      await loadUsers(connection, config, tenantId);
      expectedEvents = await loadCasefiles(connection, config, tenantId, workflowDefinitionId);
      await loadDocuments(connection, config, tenantId);
      await loadClaims(connection, config, tenantId);
      await loadSettings(connection, config, tenantId);
      await loadMerimen(connection, config, tenantId);
      manifest = await loadManifest(connection, config);
    });

    await runGates(pool, config, tenantId, expectedEvents, manifest);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});

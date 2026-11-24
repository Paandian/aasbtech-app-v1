import { addIssue, qualified } from '../db.js';
import { parseLocalDateTime } from '../helpers.js';

import type { EtlConfig } from '../config.js';
import type { EtlConnection } from '../db.js';

type SourceSetting = {
  id: number | bigint;
  key: string;
  value: string | null;
  updatedAt: string | null;
};

/**
 * Step 6: the two V3 settings rows.
 *
 * The SMTP block is deliberately not migrated: V4 reads mail configuration from the environment, and the V3 row
 * contains a password. The remaining management policy and the scheduler last-run history are JSON, so they map 1:1.
 */
export async function loadSettings(connection: EtlConnection, config: EtlConfig, tenantId: number): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);

  const rows = (await connection.query<SourceSetting[]>(
    `SELECT id, \`key\`, value, updatedAt FROM ${source('settings')} ORDER BY id`,
  )) as SourceSetting[];

  for (const row of rows) {
    let parsed: unknown;
    try {
      parsed = row.value === null ? null : (JSON.parse(row.value) as unknown);
    } catch {
      await addIssue(connection, target, {
        sourceTable: 'settings',
        sourceId: String(row.id),
        code: 'INVALID_JSON',
        detail: `Setting ${row.key} is not valid JSON; not imported.`,
        decision: 'QUARANTINE',
      });
      continue;
    }

    let key = `v3.${row.key}`;
    let value = parsed;

    if (row.key === 'management' && parsed !== null && typeof parsed === 'object') {
      const management = { ...(parsed as Record<string, unknown>) };
      if ('smtp' in management) {
        delete management['smtp'];
        await addIssue(connection, target, {
          sourceTable: 'settings',
          sourceId: String(row.id),
          code: 'SECRET_REMOVED',
          detail: 'SMTP host/user/password block not migrated; V4 uses MAIL_* environment variables.',
          decision: 'ENV_ONLY',
        });
      }
      key = 'v3.management';
      value = management;
    } else if (row.key === 'schedulerJobStatus') {
      key = 'v3.scheduler_job_status';
      value = parsed;
    }

    await connection.query(
      `INSERT INTO ${target('setting')} (tenant_id, \`key\`, value, updated_by, updated_at)
       VALUES (?, ?, ?, NULL, ?)`,
      [tenantId, key, JSON.stringify(value), parseLocalDateTime(row.updatedAt, config.sourceOffset) ?? new Date()],
    );
  }

  console.log(`settings loaded: ${String(rows.length)} (SMTP credentials dropped)`);
}

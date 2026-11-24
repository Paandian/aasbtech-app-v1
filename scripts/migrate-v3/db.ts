import mariadb from 'mariadb';

import { poolConfigFromUrl } from '../../apps/api/src/db/connection.js';

import type { EtlConfig } from './config.js';
import type { Pool, PoolConnection } from 'mariadb';

export type EtlPool = Pool;
export type EtlConnection = PoolConnection;
export type SqlValue = string | number | bigint | boolean | null;

export function createEtlPool(config: EtlConfig): EtlPool {
  return mariadb.createPool({
    ...poolConfigFromUrl(config.databaseUrl),
    /** Keep DATETIME as strings; the source values are +08 wall time and are converted explicitly. */
    dateStrings: true,
    connectionLimit: 4,
  });
}

export function qualified(schema: string, table: string): string {
  return `\`${schema}\`.\`${table}\``;
}

export async function withTransaction<T>(pool: EtlPool, work: (connection: EtlConnection) => Promise<T>): Promise<T> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function scalar(
  connection: EtlConnection | EtlPool,
  sql: string,
  params: readonly SqlValue[] = [],
): Promise<number> {
  const rows = await connection.query<Array<{ value: number | bigint | string | null }>>(sql, params);
  return Number(rows[0]?.value ?? 0);
}

export async function addIssue(
  connection: EtlConnection,
  target: (table: string) => string,
  issue: {
    sourceTable: string;
    sourceId: string | null;
    code: string;
    detail: string;
    decision: string;
  },
): Promise<void> {
  await connection.query(
    `INSERT INTO ${target('migration_issue')} (source_table, source_id, issue_code, detail, decision)
     VALUES (?, ?, ?, ?, ?)`,
    [issue.sourceTable, issue.sourceId, issue.code, issue.detail, issue.decision],
  );
}

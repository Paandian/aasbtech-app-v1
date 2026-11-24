import { addIssue, qualified } from '../db.js';

import type { EtlConfig } from '../config.js';
import type { EtlConnection, SqlValue } from '../db.js';

/**
 * Step 1: tenant-independent lookups and organisation. User rows come next because they reference every one of these.
 * All timestamps are converted from the V3 +08 wall clock to UTC exactly once.
 */
export async function loadReferenceData(connection: EtlConnection, config: EtlConfig, tenantId: number): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);
  const offset = config.sourceOffset;
  const params: SqlValue[] = [tenantId, offset, offset];

  // Any branch id referenced by districts, casefiles or user links but absent from `branches` gets a labelled
  // placeholder. V3 has 1 and 15; both are test/legacy branches.
  const missingBranches = (await connection.query<Array<{ value: number | bigint }>>(
    `SELECT DISTINCT x.branch_id AS value
     FROM (
       SELECT branchId AS branch_id FROM ${source('regions')} WHERE branchId IS NOT NULL
       UNION
       SELECT branch AS branch_id FROM ${source('casefiles')} WHERE branch IS NOT NULL
       UNION
       SELECT brId AS branch_id FROM ${source('user_branches')}
     ) x
     LEFT JOIN ${source('branches')} b ON b.id = x.branch_id
     WHERE b.id IS NULL
     ORDER BY x.branch_id`,
  )) as Array<{ value: number | bigint }>;

  for (const row of missingBranches) {
    const id = BigInt(row.value);
    await connection.query(
      `INSERT INTO ${target('branch')} (id, tenant_id, code, name, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
      [id, tenantId, `LEGACY-${String(id)}`, `Legacy branch ${String(id)} (test)`],
    );
    await addIssue(connection, target, {
      sourceTable: 'branches',
      sourceId: String(id),
      code: 'MISSING_REFERENCE',
      detail: `Branch ${String(id)} is referenced by districts/casefiles but absent from branches. Placeholder created.`,
      decision: 'TEST_DATA',
    });
  }

  await connection.query(
    `INSERT INTO ${target('branch')} (id, tenant_id, code, name, is_active, created_at, updated_at)
     SELECT b.id, ?,
            CASE WHEN b.brCode IS NULL OR b.brCode = '' OR COUNT(*) OVER (PARTITION BY b.brCode) > 1
                 THEN CONCAT('BR-', b.id) ELSE b.brCode END,
            COALESCE(NULLIF(b.name, ''), CONCAT('Branch ', b.id)),
            1,
            CONVERT_TZ(b.createdAt, ?, '+00:00'),
            CONVERT_TZ(b.updatedAt, ?, '+00:00')
     FROM ${source('branches')} b
     ORDER BY b.id`,
    params,
  );

  await connection.query(
    `INSERT INTO ${target('department')} (id, tenant_id, code, name, description, is_active, created_at, updated_at)
     SELECT d.id, ?, CONCAT('DEPT-', d.id),
            COALESCE(NULLIF(d.name, ''), CONCAT('Department ', d.id)),
            d.description, 1,
            CONVERT_TZ(d.createdAt, ?, '+00:00'),
            CONVERT_TZ(d.updatedAt, ?, '+00:00')
     FROM ${source('depts')} d
     ORDER BY d.id`,
    params,
  );

  await connection.query(
    `INSERT INTO ${target('file_classification')} (id, department_id, code, description, is_active, created_at, updated_at)
     SELECT s.id, s.deptId,
            COALESCE(NULLIF(s.subCode, ''), CONCAT('SUB-', s.id)),
            COALESCE(NULLIF(s.subCodeDesc, ''), s.subCode),
            1,
            CONVERT_TZ(s.createdAt, ?, '+00:00'),
            CONVERT_TZ(s.updatedAt, ?, '+00:00')
     FROM ${source('sub_depts')} s
     WHERE s.deptId IS NOT NULL
     ORDER BY s.id`,
    [offset, offset],
  );

  await connection.query(
    `INSERT INTO ${target('state')} (id, tenant_id, code, name, created_at, updated_at)
     SELECT st.id, ?,
            CASE WHEN st.stCode IS NULL OR st.stCode = '' OR COUNT(*) OVER (PARTITION BY st.stCode) > 1
                 THEN CONCAT('ST-', st.id) ELSE st.stCode END,
            COALESCE(NULLIF(st.name, ''), CONCAT('State ', st.id)),
            CONVERT_TZ(st.createdAt, ?, '+00:00'),
            CONVERT_TZ(st.updatedAt, ?, '+00:00')
     FROM ${source('states')} st
     ORDER BY st.id`,
    params,
  );

  await connection.query(
    `INSERT INTO ${target('district')} (id, branch_id, code, name, is_active, created_at, updated_at)
     SELECT r.id, COALESCE(r.branchId, 1),
            CASE WHEN r.regionCode IS NULL OR r.regionCode = ''
                      OR COUNT(*) OVER (PARTITION BY r.branchId, r.regionCode) > 1
                 THEN CONCAT('REG-', r.id) ELSE r.regionCode END,
            COALESCE(NULLIF(r.name, ''), CONCAT('District ', r.id)),
            1,
            CONVERT_TZ(r.createdAt, ?, '+00:00'),
            CONVERT_TZ(r.updatedAt, ?, '+00:00')
     FROM ${source('regions')} r
     ORDER BY r.id`,
    [offset, offset],
  );

  await connection.query(
    `INSERT INTO ${target('insurer')} (id, tenant_id, code, name, former_name, address_line_1, address_line_2, address_line_3, is_active, created_at, updated_at)
     SELECT i.id, ?,
            CASE WHEN i.insCode IS NULL OR i.insCode = '' OR COUNT(*) OVER (PARTITION BY i.insCode) > 1
                 THEN CONCAT('INS-', i.id) ELSE i.insCode END,
            COALESCE(NULLIF(i.name, ''), CONCAT('Insurer ', i.id)),
            NULLIF(i.formerName, ''),
            NULLIF(i.insAddLine01, ''),
            NULLIF(i.insAddLine02, ''),
            NULLIF(CONCAT_WS(', ', NULLIF(i.insTown, ''), NULLIF(i.insState, ''), NULLIF(i.insPostcode, '')), ''),
            1,
            CONVERT_TZ(i.createdAt, ?, '+00:00'),
            CONVERT_TZ(i.updatedAt, ?, '+00:00')
     FROM ${source('ins')} i
     ORDER BY i.id`,
    params,
  );

  const brokenHandlers = await connection.query<Array<{ value: number | bigint }>>(
    `SELECT h.id AS value FROM ${source('handlers')} h
     WHERE NOT EXISTS (SELECT 1 FROM ${source('ins')} i WHERE i.id = h.insId)`,
  );
  for (const row of brokenHandlers) {
    await addIssue(connection, target, {
      sourceTable: 'handlers',
      sourceId: String(row.value),
      code: 'MISSING_REFERENCE',
      detail: 'Handler references an insurer that no longer exists (test insurer).',
      decision: 'QUARANTINE',
    });
  }

  await connection.query(
    `INSERT INTO ${target('handler')} (id, insurer_id, department_id, name, office_phone, mobile, email, is_active, created_at, updated_at)
     SELECT h.id, h.insId,
            CASE WHEN EXISTS (SELECT 1 FROM ${source('depts')} d WHERE d.id = h.deptId) THEN h.deptId ELSE NULL END,
            COALESCE(NULLIF(h.name, ''), CONCAT('Handler ', h.id)),
            NULLIF(h.offTel, ''), NULLIF(h.mobile, ''), NULLIF(TRIM(h.email), ''),
            1,
            CONVERT_TZ(h.createdAt, ?, '+00:00'),
            CONVERT_TZ(h.updatedAt, ?, '+00:00')
     FROM ${source('handlers')} h
     WHERE EXISTS (SELECT 1 FROM ${source('ins')} i WHERE i.id = h.insId)
     ORDER BY h.id`,
    [offset, offset],
  );

  await connection.query(
    `INSERT INTO ${target('tat_threshold')} (id, tenant_id, insurer_id, file_classification_id, alert_days, max_days, effective_from, created_at, updated_at)
     SELECT t.id, ?, t.insId, t.subDeptId, t.tatAlert, t.tatMax, '2000-01-01', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3)
     FROM ${source('tatcharts')} t
     WHERE t.tatAlert IS NOT NULL AND t.tatMax IS NOT NULL
       AND EXISTS (SELECT 1 FROM ${source('ins')} i WHERE i.id = t.insId)
       AND EXISTS (SELECT 1 FROM ${source('sub_depts')} s WHERE s.id = t.subDeptId)
     ORDER BY t.id`,
    [tenantId],
  );

  console.log('reference data loaded');
}

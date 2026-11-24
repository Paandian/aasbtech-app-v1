import { qualified, scalar } from './db.js';

import type { EtlConfig } from './config.js';
import type { EtlPool } from './db.js';

type Check = { label: string; expected: number; actual: number };

export async function runGates(pool: EtlPool, config: EtlConfig, tenantId: number): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);

  const count = (sql: string, params: readonly (string | number | bigint | boolean | null)[] = []) =>
    scalar(pool, sql, params);

  const sourceBranches = await count(`SELECT COUNT(*) AS value FROM ${source('branches')}`);
  const missingBranches = await count(
    `SELECT COUNT(*) AS value FROM (
       SELECT branchId AS branch_id FROM ${source('regions')} WHERE branchId IS NOT NULL
       UNION
       SELECT branch AS branch_id FROM ${source('casefiles')} WHERE branch IS NOT NULL
       UNION
       SELECT brId AS branch_id FROM ${source('user_branches')}
     ) x
     LEFT JOIN ${source('branches')} b ON b.id = x.branch_id
     WHERE b.id IS NULL`,
  );
  const validHandlers = await count(
    `SELECT COUNT(*) AS value FROM ${source('handlers')} h
     WHERE EXISTS (SELECT 1 FROM ${source('ins')} i WHERE i.id = h.insId)`,
  );
  const validTat = await count(
    `SELECT COUNT(*) AS value FROM ${source('tatcharts')} t
     WHERE t.tatAlert IS NOT NULL AND t.tatMax IS NOT NULL
       AND EXISTS (SELECT 1 FROM ${source('ins')} i WHERE i.id = t.insId)
       AND EXISTS (SELECT 1 FROM ${source('sub_depts')} s WHERE s.id = t.subDeptId)`,
  );

  const checks: Check[] = [
    {
      label: 'branch (source + placeholders)',
      expected: sourceBranches + missingBranches,
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('branch')}`),
    },
    {
      label: 'department',
      expected: await count(`SELECT COUNT(*) AS value FROM ${source('depts')}`),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('department')}`),
    },
    {
      label: 'file_classification',
      expected: await count(`SELECT COUNT(*) AS value FROM ${source('sub_depts')} WHERE deptId IS NOT NULL`),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('file_classification')}`),
    },
    {
      label: 'state',
      expected: await count(`SELECT COUNT(*) AS value FROM ${source('states')}`),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('state')}`),
    },
    {
      label: 'district',
      expected: await count(`SELECT COUNT(*) AS value FROM ${source('regions')}`),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('district')}`),
    },
    {
      label: 'insurer',
      expected: await count(`SELECT COUNT(*) AS value FROM ${source('ins')}`),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('insurer')}`),
    },
    {
      label: 'handler (valid only)',
      expected: validHandlers,
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('handler')}`),
    },
    {
      label: 'tat_threshold (valid only)',
      expected: validTat,
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('tat_threshold')}`),
    },
    {
      label: 'user',
      expected: await count(`SELECT COUNT(*) AS value FROM ${source('users')}`),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('user')}`),
    },
    {
      label: 'user_role',
      expected: await count(`SELECT COUNT(*) AS value FROM ${source('user_roles')}`),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('user_role')}`),
    },
    {
      label: 'user_branch',
      expected: await count(`SELECT COUNT(*) AS value FROM ${source('user_branches')}`),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('user_branch')}`),
    },
    {
      label: 'user_department',
      expected: await count(`SELECT COUNT(*) AS value FROM ${source('user_depts')}`),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('user_department')}`),
    },
  ];

  let failed = false;
  for (const check of checks) {
    const ok = check.expected === check.actual;
    if (!ok) failed = true;
    console.log(
      `${ok ? 'ok  ' : 'FAIL'} ${check.label.padEnd(32)} ${String(check.actual)} (expected ${String(check.expected)})`,
    );
  }

  const hashMismatches = await count(
    `SELECT COUNT(*) AS value
     FROM ${source('users')} u
     JOIN ${target('user')} t ON t.id = u.id
     WHERE u.password IS NOT NULL
       AND CAST(u.password AS BINARY) <> CAST(t.password_hash AS BINARY)`,
  );
  console.log(
    `${hashMismatches === 0 ? 'ok  ' : 'FAIL'} ${'password hashes copied'.padEnd(32)} ${String(hashMismatches)} mismatches`,
  );
  if (hashMismatches !== 0) failed = true;

  const usersWithoutRole = await count(
    `SELECT COUNT(*) AS value FROM ${target('user')} u
     WHERE NOT EXISTS (SELECT 1 FROM ${target('user_role')} ur WHERE ur.user_id = u.id)`,
  );
  console.log(
    `${usersWithoutRole === 0 ? 'ok  ' : 'FAIL'} ${'users with a role'.padEnd(32)} ${String(usersWithoutRole)} without`,
  );
  if (usersWithoutRole !== 0) failed = true;

  const unusable = await count(`SELECT COUNT(*) AS value FROM ${target('user')} WHERE password_hash IS NOT NULL`);
  console.log(`info ${'users with a hash'.padEnd(32)} ${String(unusable)}`);

  const superAdmin = (await pool.query<Array<{ email: string | null }>>(
    `SELECT u.email
     FROM ${target('user')} u
     JOIN ${target('user_role')} ur ON ur.user_id = u.id
     JOIN ${target('role')} r ON r.id = ur.role_id
     WHERE r.tenant_id = ? AND r.code = 'super_admin'
     ORDER BY u.id LIMIT 5`,
    [tenantId],
  )) as Array<{ email: string | null }>;
  const emails = superAdmin.map((row) => row.email).filter((email): email is string => email !== null);
  console.log(`info ${'super_admin login(s)'.padEnd(32)} ${emails.join(', ') || '(none)'}`);

  if (failed) {
    console.error('\none or more gates failed');
    process.exitCode = 1;
    return;
  }
  console.log('\nreference/users gates passed; G8 (sign in with a V3 password) is the manual check');
}

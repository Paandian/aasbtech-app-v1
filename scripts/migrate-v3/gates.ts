import { LEGACY_STAGE_MAP } from '@aasb/contracts';

import { qualified, scalar } from './db.js';

import type { EtlConfig } from './config.js';
import type { EtlPool } from './db.js';
import type { ManifestStats } from './steps/manifest.js';

type Check = { label: string; expected: number; actual: number };

/**
 * Gate runner. `expectedEvents` comes from the same spec the loader used, so a code that silently stops inserting is
 * caught by code, not just by the total.
 */
export async function runGates(
  pool: EtlPool,
  config: EtlConfig,
  tenantId: number,
  expectedEvents: Readonly<Record<string, number>>,
  manifest: ManifestStats | null,
): Promise<void> {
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
  const casefiles = await count(`SELECT COUNT(*) AS value FROM ${source('casefiles')}`);
  const assignment = (column: string) =>
    count(
      `SELECT COUNT(*) AS value FROM ${source('casefiles')} c
       WHERE c.${column} IS NOT NULL AND c.${column} <> 0
         AND EXISTS (SELECT 1 FROM ${source('users')} u WHERE u.id = c.${column})`,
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
    {
      label: 'casefile',
      expected: casefiles,
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('casefile')}`),
    },
    {
      label: 'assignment ADJUSTER',
      expected: await assignment('adjuster'),
      actual: await count(
        `SELECT COUNT(*) AS value FROM ${target('casefile_assignment')} WHERE role_type = 'ADJUSTER'`,
      ),
    },
    {
      label: 'assignment EDITOR',
      expected: await assignment('editor'),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('casefile_assignment')} WHERE role_type = 'EDITOR'`),
    },
    {
      label: 'assignment CLERK',
      expected: await assignment('clerkInCharge'),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('casefile_assignment')} WHERE role_type = 'CLERK'`),
    },
  ];

  const validDocuments = `d.name IS NOT NULL AND TRIM(d.name) <> '' AND d.caseId IS NOT NULL
    AND EXISTS (SELECT 1 FROM ${source('casefiles')} c WHERE c.id = d.caseId)`;
  checks.push({
    label: 'document',
    expected: await count(`SELECT COUNT(*) AS value FROM ${source('documents')} d WHERE ${validDocuments}`),
    actual: await count(`SELECT COUNT(*) AS value FROM ${target('document')}`),
  });
  for (const [stage, code] of [
    ['1', 'INITIAL'],
    ['2', 'ADJUSTER'],
    ['3', 'EDITED'],
    ['4', 'FINAL'],
  ] as const) {
    checks.push({
      label: `document ${code}`,
      expected: await count(
        `SELECT COUNT(*) AS value FROM ${source('documents')} d WHERE ${validDocuments} AND d.docStageId = ?`,
        [stage],
      ),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('document')} WHERE section_code = ?`, [code]),
    });
  }
  checks.push({
    label: 'document duplicate rows',
    expected: await count(
      `SELECT COUNT(*) AS value FROM ${source('documents')} d
       WHERE ${validDocuments} AND d.name IN (
         SELECT name FROM ${source('documents')}
         WHERE name IS NOT NULL AND TRIM(name) <> ''
         GROUP BY name HAVING COUNT(*) > 1
       )`,
    ),
    actual: await count(
      `SELECT COUNT(*) AS value FROM ${target('document')} WHERE storage_key IN (
         SELECT storage_key FROM ${target('document')} GROUP BY storage_key HAVING COUNT(*) > 1
       )`,
    ),
  });

  const claimComponents = `COALESCE(cl.travMileage, 0) + COALESCE(cl.additional, 0) + COALESCE(cl.sdAndStamps, 0)
    + COALESCE(cl.medicalReport, 0) + COALESCE(cl.policeDoc, 0) + COALESCE(cl.jpjDoc, 0)
    + COALESCE(cl.misc, 0) + COALESCE(cl.typing, 0)`;
  checks.push(
    {
      label: 'legacy_claim',
      expected: await count(`SELECT COUNT(*) AS value FROM ${source('claims')}`),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('legacy_claim')}`),
    },
    {
      label: 'casefile_claim',
      expected: await count(
        `SELECT COUNT(DISTINCT cl.caseId) AS value FROM ${source('claims')} cl
         JOIN ${source('casefiles')} f ON f.id = cl.caseId`,
      ),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('casefile_claim')}`),
    },
    {
      label: 'monthly_group',
      expected: await count(`SELECT COUNT(*) AS value FROM ${source('claim_monthly')}`),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('monthly_claim_group')}`),
    },
    {
      label: 'monthly lines A',
      expected: await count(
        `SELECT COUNT(*) AS value FROM ${source('claims')} cl
         JOIN ${source('claim_monthly')} g ON g.id = cl.claimMonthlyId
         WHERE g.status NOT IN ('PRE-DRAFT', 'DRAFT')`,
      ),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('monthly_claim_line')} WHERE section = 'A'`),
    },
    {
      label: 'monthly lines B',
      expected: await count(`SELECT COUNT(*) AS value FROM ${source('claim_section_b')}`),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('monthly_claim_line')} WHERE section = 'B'`),
    },
    {
      label: 'monthly lines C',
      expected: await count(`SELECT COUNT(*) AS value FROM ${source('claim_section_c')}`),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('monthly_claim_line')} WHERE section = 'C'`),
    },
    {
      label: 'monthly notes',
      expected:
        (await count(
          `SELECT COUNT(*) AS value FROM ${source('monthly_notes')} n
           JOIN ${source('claim_monthly')} g ON g.id = n.monthlyGroupId`,
        )) +
        (await count(
          `SELECT COUNT(*) AS value FROM ${source('claim_notes')} n
           JOIN ${source('claims')} cl ON cl.id = n.claimId
           JOIN ${source('claim_monthly')} g ON g.id = cl.claimMonthlyId`,
        )),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('monthly_claim_note')}`),
    },
    {
      label: 'claim attachments',
      expected: await count(
        `SELECT COUNT(*) AS value FROM ${source('claim_attachments')} a
         JOIN ${source('claim_monthly')} g ON g.id = a.claimMonthlyId`,
      ),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('monthly_claim_attachment')}`),
    },
    {
      label: 'payment receipts',
      expected: await count(
        `SELECT COUNT(*) AS value FROM ${source('claim_receipts')} r
         JOIN ${source('claim_monthly')} g ON g.id = r.monthlyGroupId`,
      ),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('payment_receipt')}`),
    },
    {
      label: 'legacy approval archive',
      expected: await count(
        `SELECT COUNT(*) AS value FROM ${source('claim_monthly')} g
         WHERE g.managerId IS NOT NULL OR g.managerApprovedAt IS NOT NULL OR g.managerComment IS NOT NULL
            OR g.payrollClerkId IS NOT NULL OR g.payrollClerkApprovedAt IS NOT NULL OR g.payrollClerkComment IS NOT NULL
            OR g.payrollManagerId IS NOT NULL OR g.payrollManagerApprovedAt IS NOT NULL OR g.payrollManagerComment IS NOT NULL`,
      ),
      actual: await count(
        `SELECT COUNT(*) AS value FROM ${target('monthly_claim_group')} WHERE legacy_approval IS NOT NULL`,
      ),
    },
  );

  checks.push(
    {
      label: 'setting',
      expected: await count(`SELECT COUNT(*) AS value FROM ${source('settings')}`),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('setting')}`),
    },
    {
      label: 'merimen pending rows',
      expected: await count(
        `SELECT COUNT(*) AS value FROM (
           SELECT merimen_case_id, insurance_claim_no FROM ${source('merimen_data')}
           GROUP BY merimen_case_id, insurance_claim_no
         ) pairs`,
      ),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('integration_row')} WHERE status = 'PENDING'`),
    },
    {
      label: 'integration batch',
      expected: 1,
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('integration_batch')}`),
    },
  );

  let failed = false;

  const leakedSecrets = await count(
    `SELECT COUNT(*) AS value FROM ${target('setting')} WHERE JSON_CONTAINS_PATH(value, 'one', '$.smtp') = 1`,
  );
  console.log(
    `${leakedSecrets === 0 ? 'ok  ' : 'FAIL'} ${'no SMTP block in settings'.padEnd(32)} ${String(leakedSecrets)} found`,
  );
  if (leakedSecrets !== 0) failed = true;

  if (manifest === null) {
    console.log(`warn ${'manifest (G7)'.padEnd(32)} not run; no manifest file`);
  } else {
    checks.push(
      {
        label: 'document sized rows',
        expected: manifest.totalRows - manifest.missingRows,
        actual: manifest.sizedRows,
      },
      {
        label: 'MISSING_FILE issues',
        expected: manifest.missingFiles,
        actual: await count(
          `SELECT COUNT(*) AS value FROM ${target('migration_issue')} WHERE issue_code = 'MISSING_FILE'`,
        ),
      },
      {
        label: 'ORPHAN_FILE issues',
        expected: manifest.orphanFiles,
        actual: await count(
          `SELECT COUNT(*) AS value FROM ${target('migration_issue')} WHERE issue_code = 'ORPHAN_FILE'`,
        ),
      },
    );
    if (manifest.hashFile !== null) {
      checks.push({
        label: 'document hashed keys',
        expected: manifest.matchedKeys,
        actual: manifest.hashedKeys,
      });
    }

    console.log(
      `info ${'manifest reconciliation'.padEnd(32)} ${String(manifest.files)} files, ${String(manifest.matchedKeys)} matched, ` +
        `${String(manifest.missingFiles)} missing, ${String(manifest.orphanFiles)} orphan`,
    );
    if (manifest.missingFiles > 0) {
      console.log(
        `warn ${'G7 missing files'.padEnd(32)} ${String(manifest.missingFiles)} keys kept, flagged MISSING_FILE for owner review`,
      );
    }
  }

  for (const status of ['DRAFT', 'PENDING', 'PAYROLL_CLERK_APPROVED']) {
    checks.push({
      label: `group status ${status}`,
      expected: await count(`SELECT COUNT(*) AS value FROM ${source('claim_monthly')} WHERE status = ?`, [status]),
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('monthly_claim_group')} WHERE status = ?`, [status]),
    });
  }

  for (const [field, sourceColumn] of [
    ['insured', 'insuredIC'],
    ['driver', 'insuredDriverIc'],
    ['third_party', 'thirdPartyClaimantIc'],
  ] as const) {
    checks.push({
      label: `nric ${field} sealed`,
      expected: await count(
        `SELECT COUNT(*) AS value FROM ${source('casefiles')} WHERE NULLIF(TRIM(${sourceColumn}), '') IS NOT NULL`,
      ),
      actual: await count(
        `SELECT COUNT(*) AS value FROM ${target('casefile')} WHERE ${field === 'third_party' ? 'third_party_nric_enc' : `${field}_nric_enc`} IS NOT NULL`,
      ),
    });
  }

  for (const [code, expected] of Object.entries(expectedEvents)) {
    checks.push({
      label: `event ${code}`,
      expected,
      actual: await count(`SELECT COUNT(*) AS value FROM ${target('casefile_event')} WHERE event_code = ?`, [code]),
    });
  }

  for (const check of checks) {
    const ok = check.expected === check.actual;
    if (!ok) failed = true;
    console.log(
      `${ok ? 'ok  ' : 'FAIL'} ${check.label.padEnd(32)} ${String(check.actual)} (expected ${String(check.expected)})`,
    );
  }

  // G2: ids are preserved, so min, max and the number of distinct ids must match exactly.
  const sourceIds = (await pool.query<
    Array<{ min_id: number | bigint; max_id: number | bigint; ids: number | bigint }>
  >(`SELECT MIN(id) AS min_id, MAX(id) AS max_id, COUNT(DISTINCT id) AS ids FROM ${source('casefiles')}`)) as Array<{
    min_id: number | bigint;
    max_id: number | bigint;
    ids: number | bigint;
  }>;
  const targetIds = (await pool.query<
    Array<{ min_id: number | bigint; max_id: number | bigint; ids: number | bigint }>
  >(`SELECT MIN(id) AS min_id, MAX(id) AS max_id, COUNT(DISTINCT id) AS ids FROM ${target('casefile')}`)) as Array<{
    min_id: number | bigint;
    max_id: number | bigint;
    ids: number | bigint;
  }>;
  const sourceRange = sourceIds[0];
  const targetRange = targetIds[0];
  const idsMatch =
    sourceRange !== undefined &&
    targetRange !== undefined &&
    String(sourceRange.min_id) === String(targetRange.min_id) &&
    String(sourceRange.max_id) === String(targetRange.max_id) &&
    String(sourceRange.ids) === String(targetRange.ids);
  console.log(
    `${idsMatch ? 'ok  ' : 'FAIL'} ${'casefile id integrity'.padEnd(32)} ${String(targetRange?.min_id)}-${String(targetRange?.max_id)}`,
  );
  if (!idsMatch) failed = true;

  const documentIds = (await pool.query<
    Array<{ min_id: number | bigint; max_id: number | bigint; ids: number | bigint }>
  >(`SELECT MIN(id) AS min_id, MAX(id) AS max_id, COUNT(DISTINCT id) AS ids FROM ${target('document')}`)) as Array<{
    min_id: number | bigint;
    max_id: number | bigint;
    ids: number | bigint;
  }>;
  const documentRange = documentIds[0];
  console.log(
    `info ${'document id range'.padEnd(32)} ${String(documentRange?.min_id)}-${String(documentRange?.max_id)} (${String(documentRange?.ids)} ids)`,
  );

  for (const [label, sourceTable, targetTable] of [
    ['legacy_claim id integrity', 'claims', 'legacy_claim'],
    ['monthly_group id integrity', 'claim_monthly', 'monthly_claim_group'],
  ] as const) {
    const rangeOf = async (table: string, schema: string) => {
      const rows = (await pool.query<Array<{ min_id: number | bigint; max_id: number | bigint; ids: number | bigint }>>(
        `SELECT MIN(id) AS min_id, MAX(id) AS max_id, COUNT(DISTINCT id) AS ids FROM \`${schema}\`.\`${table}\``,
      )) as Array<{ min_id: number | bigint; max_id: number | bigint; ids: number | bigint }>;
      return rows[0];
    };
    const expected = await rangeOf(sourceTable, config.sourceSchema);
    const actual = await rangeOf(targetTable, config.targetSchema);
    const same =
      expected !== undefined &&
      actual !== undefined &&
      String(expected.min_id) === String(actual.min_id) &&
      String(expected.max_id) === String(actual.max_id) &&
      String(expected.ids) === String(actual.ids);
    console.log(
      `${same ? 'ok  ' : 'FAIL'} ${label.padEnd(32)} ${String(actual?.min_id)}-${String(actual?.max_id)} (${String(actual?.ids)} ids)`,
    );
    if (!same) failed = true;
  }

  // G4: every legacy code maps to the agreed phase/work_state, and the stored code matches the source row.
  let stageMismatches = 0;
  for (const [stage, mapped] of Object.entries(LEGACY_STAGE_MAP)) {
    stageMismatches += await count(
      `SELECT COUNT(*) AS value FROM ${target('casefile')}
       WHERE legacy_file_status = ? AND (phase <> ? OR work_state <> ?)`,
      [stage, mapped.phase, mapped.work_state],
    );
  }
  stageMismatches += await count(
    `SELECT COUNT(*) AS value FROM ${target('casefile')} WHERE legacy_file_status IS NULL`,
  );
  stageMismatches += await count(
    `SELECT COUNT(*) AS value
     FROM ${source('casefiles')} s
     JOIN ${target('casefile')} t ON t.id = s.id
     WHERE NOT (s.fileStatus <=> t.legacy_file_status COLLATE utf8mb4_0900_ai_ci)`,
  );
  console.log(
    `${stageMismatches === 0 ? 'ok  ' : 'FAIL'} ${'stage bijection (G4)'.padEnd(32)} ${String(stageMismatches)} mismatches`,
  );
  if (stageMismatches !== 0) failed = true;

  // G3: invoice totals are compared in cents so a floating-point representation cannot hide a difference.
  const sourceCents = await count(
    `SELECT COALESCE(SUM(CASE
       WHEN TRIM(COALESCE(invTotal, '')) = '' THEN 0
       WHEN REPLACE(REPLACE(TRIM(invTotal), ',', ''), ' ', '') REGEXP '^-?[0-9]+(\\\\.[0-9]+)?$'
         THEN CAST(REPLACE(REPLACE(TRIM(invTotal), ',', ''), ' ', '') AS DECIMAL(12, 2))
       ELSE 0 END), 0) AS value FROM ${source('casefiles')}`,
  );
  const targetCents = await count(`SELECT COALESCE(SUM(invoice_total), 0) AS value FROM ${target('casefile')}`);
  const centsMatch = Math.round(sourceCents * 100) === Math.round(targetCents * 100);
  console.log(
    `${centsMatch ? 'ok  ' : 'FAIL'} ${'invoice total (2dp)'.padEnd(32)} ${targetCents.toFixed(2)} (expected ${sourceCents.toFixed(2)})`,
  );
  if (!centsMatch) failed = true;

  const sourceClaimTotal = await count(
    `SELECT COALESCE(SUM(${claimComponents}), 0) AS value FROM ${source('claims')} cl`,
  );
  const targetClaimTotal = await count(
    `SELECT COALESCE(SUM(COALESCE(mileage, 0) + COALESCE(additional, 0) + COALESCE(sd_stamps, 0)
       + COALESCE(medical_report, 0) + COALESCE(police_doc, 0) + COALESCE(jpj_doc, 0)
       + COALESCE(misc, 0) + COALESCE(typing, 0)), 0) AS value FROM ${target('legacy_claim')}`,
  );
  const claimCentsMatch = Math.round(sourceClaimTotal * 100) === Math.round(targetClaimTotal * 100);
  console.log(
    `${claimCentsMatch ? 'ok  ' : 'FAIL'} ${'claim components (2dp)'.padEnd(32)} ${targetClaimTotal.toFixed(2)} (expected ${sourceClaimTotal.toFixed(2)})`,
  );
  if (!claimCentsMatch) failed = true;

  const sourcePaid = await count(`SELECT COALESCE(SUM(paidAmount), 0) AS value FROM ${source('claim_monthly')}`);
  const targetPaid = await count(`SELECT COALESCE(SUM(paid_amount), 0) AS value FROM ${target('monthly_claim_group')}`);
  const paidMatch = Math.round(sourcePaid * 100) === Math.round(targetPaid * 100);
  console.log(
    `${paidMatch ? 'ok  ' : 'FAIL'} ${'monthly paid total (2dp)'.padEnd(32)} ${targetPaid.toFixed(2)} (expected ${sourcePaid.toFixed(2)})`,
  );
  if (!paidMatch) failed = true;

  const nonMigrationEvents = await count(
    `SELECT COUNT(*) AS value FROM ${target('casefile_event')} WHERE source <> 'MIGRATION'`,
  );
  console.log(
    `${nonMigrationEvents === 0 ? 'ok  ' : 'FAIL'} ${'event source = MIGRATION'.padEnd(32)} ${String(nonMigrationEvents)} other`,
  );
  if (nonMigrationEvents !== 0) failed = true;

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

  const issues = await count(`SELECT COUNT(*) AS value FROM ${target('migration_issue')}`);
  console.log(`info ${'migration issues'.padEnd(32)} ${String(issues)}`);

  if (failed) {
    console.error('\none or more gates failed');
    process.exitCode = 1;
    return;
  }
  console.log(
    '\ncasefile/reference/user gates passed; G8 (sign in with a V3 password) is the manual check' +
      (manifest !== null && (manifest.missingFiles > 0 || manifest.orphanFiles > 0)
        ? `; G7 has ${String(manifest.missingFiles)} missing and ${String(manifest.orphanFiles)} orphan file(s) for review`
        : ''),
  );
}

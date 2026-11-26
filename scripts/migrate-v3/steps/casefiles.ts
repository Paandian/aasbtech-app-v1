import { LEGACY_STAGE_MAP } from '@aasb/contracts';

import { createSecretBox } from '../../../apps/api/src/crypto/secret-box.js';
import { addIssue, qualified } from '../db.js';

import type { SecretBox } from '../../../apps/api/src/crypto/secret-box.js';
import type { EtlConfig } from '../config.js';
import type { EtlConnection } from '../db.js';

type SourceCasefile = {
  id: number | bigint;
  insuredIC: string | null;
  insuredDriverIc: string | null;
  thirdPartyClaimantIc: string | null;
};

type EventSpec = {
  code: string;
  /** The phase this milestone belongs to; rendered in the timeline. */
  phase: string;
  /** SQL expression on `c` (the source casefile) for the event instant, already converted to UTC. */
  occurred: string;
  /** SQL expression for the actor's user id, or NULL. */
  actor: string;
  /** Only insert when this condition holds. */
  where: string;
  expected: string;
};

const NRIC_CHUNK = 500;

export function casefileNricContext(casefileId: string, field: 'insured' | 'driver' | 'third_party'): string {
  return `casefile:${casefileId}:${field}`;
}

/**
 * Step 3: casefiles, their current holders and a backfilled event timeline.
 *
 * `fileStatus` maps through the reversible table in `@aasb/contracts`; gate G4 re-checks every row. Date-only columns
 * keep their V3 wall date (a DATE has no time zone); DATETIME columns and event instants are converted from +08 to UTC
 * exactly once. The current holder is one active assignment per role; V3 overwrote history, so nothing earlier can be
 * recovered and nothing is invented.
 */
export async function loadCasefiles(
  connection: EtlConnection,
  config: EtlConfig,
  tenantId: number,
  workflowDefinitionId: number,
): Promise<Record<string, number>> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);
  const tz = `'${config.sourceOffset}'`;

  const phaseCases = Object.entries(LEGACY_STAGE_MAP)
    .map(([stage, mapped]) => `WHEN '${stage}' THEN '${mapped.phase}'`)
    .join(' ');
  const stateCases = Object.entries(LEGACY_STAGE_MAP)
    .map(([stage, mapped]) => `WHEN '${stage}' THEN '${mapped.work_state}'`)
    .join(' ');

  // The text invoice column contains 2-decimal values plus twelve oddities (negatives and 3-decimal rounding). Anything
  // that is not numeric becomes NULL and is recorded as an issue below, so strict mode cannot abort the load.
  const invoiceAmount = `CASE
      WHEN TRIM(COALESCE(c.invTotal, '')) = '' THEN NULL
      WHEN REPLACE(REPLACE(TRIM(c.invTotal), ',', ''), ' ', '') REGEXP '^-?[0-9]+(\\\\.[0-9]+)?$'
        THEN CAST(REPLACE(REPLACE(TRIM(c.invTotal), ',', ''), ' ', '') AS DECIMAL(12, 2))
      ELSE NULL
    END`;

  await connection.query(
    `INSERT INTO ${target('casefile')} (
       id, tenant_id, workflow_definition_id, phase, work_state, reference_no,
       branch_id, department_id, file_classification_id, insurer_id, handler_id,
       claim_no, vehicle_no, vehicle_no_normalised, vehicle_model,
       date_of_loss, time_of_loss, state_id, district_id, place_of_loss, postcode,
       insured_name, insured_nric_enc, insured_phone, insured_email,
       driver_name, driver_nric_enc, driver_phone, driver_email,
       policy_no, cover_from, cover_to, police_report_no, police_report_date, police_report_time,
       solicitor_name, solicitor_phone, solicitor_email,
       counsel_name, counsel_phone, counsel_email,
       third_party_name, third_party_nric_enc, third_party_phone, third_party_email,
       third_party_vehicle_no, third_party_vehicle_model, third_party_solicitor, third_party_solicitor_email,
       insurer_comment, received_at, insurer_assigned_at,
       invoiced_at, invoice_no, invoice_fee_note, invoice_total,
       dispatched_at, closed_at, closed_by, cancelled_at, cancelled_by, cancel_reason,
       is_flagged, flag_reason, legacy_file_status, legacy_case_from,
       created_by, created_at, updated_at, deleted_at, row_version
     )
     SELECT
       c.id, ?, ?,
       CASE c.fileStatus ${phaseCases} END,
       CASE c.fileStatus ${stateCases} END,
       NULL,
       c.branch, c.refType, c.subRefType, c.insurer,
       CASE WHEN EXISTS (
         SELECT 1 FROM ${source('handlers')} h
         JOIN ${source('ins')} i ON i.id = h.insId
         WHERE h.id = c.handler
       ) THEN c.handler ELSE NULL END,
       LEFT(c.claimNo, 60),
       LEFT(c.vehicleNo, 40),
       NULLIF(UPPER(REGEXP_REPLACE(COALESCE(c.vehicleNo, ''), '[^0-9A-Za-z]', '')), ''),
       NULL,
       c.dateOfLoss, c.timeOfLoss, c.stateOfLoss, NULL, LEFT(c.placeOfLoss, 255),
       CAST(NULLIF(c.placeOfLossPostcode, 0) AS CHAR),
       LEFT(c.insuredName, 160), NULL, LEFT(c.insuredTel, 40), LEFT(c.insuredEmail, 160),
       LEFT(c.insuredDriverName, 160), NULL, LEFT(c.insuredDriverTel, 40), LEFT(c.insuredDriverEmail, 160),
       LEFT(c.policyNo, 80), c.coverFrom, c.coverTo,
       LEFT(c.policeReportNo, 80), c.policeReportDate, c.policeReportTime,
       LEFT(c.solicitorName, 160), LEFT(c.solicitorTel, 40), LEFT(c.solicitorEmail, 160),
       LEFT(c.counselName, 160), LEFT(c.counselTel, 40), LEFT(c.counselEmail, 160),
       LEFT(c.thirdPartyClaimantName, 160), NULL, LEFT(c.thirdPartyClaimantTel, 40), LEFT(c.thirdPartyClaimantEmail, 160),
       LEFT(c.thirdPartyClaimantVehicleNo, 40), LEFT(c.thirdPartyClaimantVehicleModel, 80),
       LEFT(c.thirdPartyClaimantSolicitor, 160), LEFT(c.thirdPartyClaimantSolicitorEmail, 160),
       c.insComment,
       c.dateOfAssign, c.dateOfAssign,
       c.dateFinal, LEFT(c.invNo, 100), c.invFeeNote, ${invoiceAmount},
       c.dateDispatch, c.dateClosed, NULLIF(c.closedBy, 0), c.dateOfCancel, NULLIF(c.cancelBy, 0), NULL,
       CASE WHEN c.flag IN (2, 3) THEN 1 ELSE 0 END,
       CASE c.flag WHEN 2 THEN 'SUSPECTED FRAUD' WHEN 3 THEN 'FRAUD' ELSE NULL END,
       c.fileStatus, LEFT(c.caseFrom, 32),
       NULLIF(c.createdBy, 0),
       CONVERT_TZ(c.createdAt, ${tz}, '+00:00'),
       CONVERT_TZ(c.updatedAt, ${tz}, '+00:00'),
       NULL, 1
     FROM ${source('casefiles')} c
     ORDER BY c.id`,
    [tenantId, workflowDefinitionId],
  );

  await loadNric(connection, config, tenantId);
  await loadAssignments(connection, config);
  const expectedEvents = await loadEvents(connection, config, tenantId);
  const comments = await loadComments(connection, config, tenantId);
  await flagCasefileIssues(connection, config);

  const totalEvents = Object.values(expectedEvents).reduce((sum, value) => sum + value, 0);
  console.log(`casefiles loaded with ${String(totalEvents)} events and ${String(comments)} comments`);
  return expectedEvents;
}

/** V3 comment rows are plain text; copy the thread and keep the V3 author + timestamps. Empty bodies are skipped. */
async function loadComments(connection: EtlConnection, config: EtlConfig, tenantId: number): Promise<number> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);
  const tz = config.sourceOffset;

  const result = (await connection.query(
    `INSERT INTO ${target('casefile_comment')} (casefile_id, user_id, body, created_at, edited_at, deleted_at)
     SELECT s.caseId, s.createdBy, s.comment,
            CONVERT_TZ(s.createdAt, ?, '+00:00'),
            CASE WHEN s.updatedAt > s.createdAt THEN CONVERT_TZ(s.updatedAt, ?, '+00:00') ELSE NULL END,
            NULL
       FROM ${source('comments')} s
       JOIN ${target('casefile')} c ON c.id = s.caseId AND c.tenant_id = ?
       JOIN ${target('user')} u ON u.id = s.createdBy
      WHERE s.caseId IS NOT NULL
        AND s.comment IS NOT NULL
        AND TRIM(s.comment) <> ''`,
    [tz, tz, tenantId],
  )) as { affectedRows?: number };

  return Number(result.affectedRows ?? 0);
}

/** NRIC encryption needs the application key, so it is done in a second pass rather than in SQL. */
async function loadNric(connection: EtlConnection, config: EtlConfig, tenantId: number): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);
  const secretBox = createSecretBox(config.encryptionKey);

  let after = 0n;
  for (;;) {
    const rows = (await connection.query<SourceCasefile[]>(
      `SELECT id, insuredIC, insuredDriverIc, thirdPartyClaimantIc
       FROM ${source('casefiles')}
       WHERE id > ?
         AND (NULLIF(TRIM(insuredIC), '') IS NOT NULL
              OR NULLIF(TRIM(insuredDriverIc), '') IS NOT NULL
              OR NULLIF(TRIM(thirdPartyClaimantIc), '') IS NOT NULL)
       ORDER BY id
       LIMIT ${String(NRIC_CHUNK)}`,
      [after],
    )) as SourceCasefile[];

    const last = rows[rows.length - 1];
    if (last === undefined) break;
    after = BigInt(last.id);

    const updates = rows.map((row) => {
      const id = BigInt(row.id);
      return [
        sealNric(secretBox, row.insuredIC, casefileNricContext(String(id), 'insured')),
        sealNric(secretBox, row.insuredDriverIc, casefileNricContext(String(id), 'driver')),
        sealNric(secretBox, row.thirdPartyClaimantIc, casefileNricContext(String(id), 'third_party')),
        id,
        tenantId,
      ];
    });

    await connection.batch(
      `UPDATE ${target('casefile')}
       SET insured_nric_enc = ?, driver_nric_enc = ?, third_party_nric_enc = ?
       WHERE id = ? AND tenant_id = ?`,
      updates,
    );
  }
}

function sealNric(secretBox: SecretBox, value: string | null, context: string): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed.length === 0 ? null : secretBox.seal(trimmed, context);
}

async function loadAssignments(connection: EtlConnection, config: EtlConfig): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);
  const tz = `'${config.sourceOffset}'`;

  const assignments = [
    {
      role: 'ADJUSTER',
      user: 'c.adjuster',
      assignedBy: 'c.assignAdjBy',
      assignedAt: `COALESCE(c.dateOfAdj, c.dateOfAssign, c.createdAt)`,
      acceptedAt: 'c.dateStartInv',
    },
    {
      role: 'EDITOR',
      user: 'c.editor',
      assignedBy: 'c.assignEdiBy',
      assignedAt: `COALESCE(c.dateOfEdi, c.createdAt)`,
      acceptedAt: 'c.dateStartEdi',
    },
    {
      role: 'CLERK',
      user: 'c.clerkInCharge',
      assignedBy: 'c.assignClerkBy',
      assignedAt: `COALESCE(c.dateAssignFormatting, c.createdAt)`,
      acceptedAt: 'c.dateStartFormatting',
    },
  ] as const;

  for (const assignment of assignments) {
    await connection.query(
      `INSERT INTO ${target('casefile_assignment')} (
         casefile_id, role_type, user_id, branch_id, assigned_by, assigned_at, accepted_at,
         completed_at, ended_at, end_reason, active_key
       )
       SELECT c.id, ?, ${assignment.user}, c.branch, NULLIF(${assignment.assignedBy}, 0),
              CONVERT_TZ(${assignment.assignedAt}, ${tz}, '+00:00'),
              CONVERT_TZ(${assignment.acceptedAt}, ${tz}, '+00:00'),
              NULL, NULL, NULL, CONCAT(c.id, ':${assignment.role}')
       FROM ${source('casefiles')} c
       WHERE ${assignment.user} IS NOT NULL AND ${assignment.user} <> 0
         AND EXISTS (SELECT 1 FROM ${source('users')} u WHERE u.id = ${assignment.user})
       ORDER BY c.id`,
      [assignment.role],
    );
  }

  // V3 records the branch on the casefile but not which clerk holds the BRANCH assignment role. Inventing a holder would
  // create access that never existed, so the BRANCH role is left to the new workflow and recorded as a known loss.
  console.log('assignments loaded');
}

/**
 * One event per populated V3 date column, plus REGISTERED (falling back to `createdAt`). Returns the expected event count
 * for gate G13. Events are append-only and ordered by `occurred_at`, not by insert order.
 */
async function loadEvents(
  connection: EtlConnection,
  config: EtlConfig,
  tenantId: number,
): Promise<Record<string, number>> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);
  const tz = `'${config.sourceOffset}'`;
  const at = (column: string) => `CONVERT_TZ(c.${column}, ${tz}, '+00:00')`;
  const actor = (column: string) =>
    `CASE WHEN c.${column} IS NULL OR c.${column} = 0 THEN NULL
          WHEN EXISTS (SELECT 1 FROM ${source('users')} u WHERE u.id = c.${column}) THEN c.${column}
          ELSE NULL END`;

  const events: EventSpec[] = [
    {
      code: 'REGISTERED',
      phase: 'INTAKE',
      occurred: `COALESCE(${at('dateOfReg')}, ${at('createdAt')})`,
      actor: actor('createdBy'),
      where: '1 = 1',
      expected: '1 = 1',
    },
    {
      code: 'DOCUMENTS_APPLIED',
      phase: 'INTAKE',
      occurred: at('applyDocDate'),
      actor: actor('applyDocBy'),
      where: 'c.applyDocDate IS NOT NULL',
      expected: 'c.applyDocDate IS NOT NULL',
    },
    {
      code: 'BRANCH_ACCEPTED',
      phase: 'INTAKE',
      occurred: at('dateOfAdj'),
      actor: actor('assignAdjBy'),
      where: 'c.dateOfAdj IS NOT NULL',
      expected: 'c.dateOfAdj IS NOT NULL',
    },
    {
      code: 'ADJUSTER_ACCEPTED',
      phase: 'INVESTIGATION',
      occurred: at('dateStartInv'),
      actor: actor('adjuster'),
      where: 'c.dateStartInv IS NOT NULL',
      expected: 'c.dateStartInv IS NOT NULL',
    },
    {
      code: 'INVESTIGATION_COMPLETED',
      phase: 'INVESTIGATION',
      occurred: at('dateEndInv'),
      actor: actor('adjuster'),
      where: 'c.dateEndInv IS NOT NULL',
      expected: 'c.dateEndInv IS NOT NULL',
    },
    {
      code: 'EDITOR_ASSIGNED',
      phase: 'EDITING',
      occurred: at('dateOfEdi'),
      actor: actor('assignEdiBy'),
      where: 'c.dateOfEdi IS NOT NULL',
      expected: 'c.dateOfEdi IS NOT NULL',
    },
    {
      code: 'EDITING_ACCEPTED',
      phase: 'EDITING',
      occurred: at('dateStartEdi'),
      actor: actor('editor'),
      where: 'c.dateStartEdi IS NOT NULL',
      expected: 'c.dateStartEdi IS NOT NULL',
    },
    {
      code: 'EDITING_COMPLETED',
      phase: 'EDITING',
      occurred: at('dateEndEdi'),
      actor: actor('editor'),
      where: 'c.dateEndEdi IS NOT NULL',
      expected: 'c.dateEndEdi IS NOT NULL',
    },
    {
      code: 'APPROVED',
      phase: 'APPROVAL',
      occurred: at('dateOfApproval'),
      actor: actor('approvedBy'),
      where: 'c.dateOfApproval IS NOT NULL',
      expected: 'c.dateOfApproval IS NOT NULL',
    },
    {
      code: 'FORMATTING_ASSIGNED',
      phase: 'FORMATTING',
      occurred: at('dateAssignFormatting'),
      actor: actor('assignClerkBy'),
      where: 'c.dateAssignFormatting IS NOT NULL',
      expected: 'c.dateAssignFormatting IS NOT NULL',
    },
    {
      code: 'FORMATTING_ACCEPTED',
      phase: 'FORMATTING',
      occurred: at('dateStartFormatting'),
      actor: actor('clerkInCharge'),
      where: 'c.dateStartFormatting IS NOT NULL',
      expected: 'c.dateStartFormatting IS NOT NULL',
    },
    {
      code: 'FORMATTING_COMPLETED',
      phase: 'FORMATTING',
      occurred: at('dateEndFormatting'),
      actor: actor('clerkInCharge'),
      where: 'c.dateEndFormatting IS NOT NULL',
      expected: 'c.dateEndFormatting IS NOT NULL',
    },
    {
      code: 'INVOICED',
      phase: 'INVOICING',
      occurred: at('dateFinal'),
      actor: actor('finalBy'),
      where: 'c.dateFinal IS NOT NULL',
      expected: 'c.dateFinal IS NOT NULL',
    },
    {
      code: 'DISPATCHED',
      phase: 'DISPATCH',
      occurred: at('dateDispatch'),
      actor: actor('dispatchBy'),
      where: 'c.dateDispatch IS NOT NULL',
      expected: 'c.dateDispatch IS NOT NULL',
    },
    {
      code: 'CLOSED',
      phase: 'CLOSED',
      occurred: at('dateClosed'),
      actor: actor('closedBy'),
      where: 'c.dateClosed IS NOT NULL',
      expected: 'c.dateClosed IS NOT NULL',
    },
    {
      code: 'CANCELLED',
      phase: 'CANCELLED',
      occurred: at('dateOfCancel'),
      actor: actor('cancelBy'),
      where: 'c.dateOfCancel IS NOT NULL',
      expected: 'c.dateOfCancel IS NOT NULL',
    },
  ];

  const expected: Record<string, number> = {};
  for (const event of events) {
    await connection.query(
      `INSERT INTO ${target('casefile_event')} (
         tenant_id, casefile_id, event_code, phase_from, phase_to, state_from, state_to,
         actor_user_id, source, payload, correlation_id, occurred_at
       )
       SELECT ?, c.id, ?, NULL, ?, NULL, NULL, ${event.actor}, 'MIGRATION', NULL, NULL, ${event.occurred}
       FROM ${source('casefiles')} c
       WHERE ${event.where}
       ORDER BY c.id`,
      [tenantId, event.code, event.phase],
    );

    const rows = await connection.query<Array<{ value: number | bigint }>>(
      `SELECT COUNT(*) AS value FROM ${source('casefiles')} c WHERE ${event.expected}`,
    );
    expected[event.code] = Number(rows[0]?.value ?? 0);
  }

  return expected;
}

async function flagCasefileIssues(connection: EtlConnection, config: EtlConfig): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);

  const missingHandlers = (await connection.query<Array<{ id: number | bigint }>>(
    `SELECT c.id FROM ${source('casefiles')} c
     WHERE c.handler IS NOT NULL AND c.handler <> 0
       AND NOT EXISTS (SELECT 1 FROM ${source('handlers')} h WHERE h.id = c.handler)`,
  )) as Array<{ id: number | bigint }>;
  for (const row of missingHandlers) {
    await addIssue(connection, target, {
      sourceTable: 'casefiles',
      sourceId: String(row.id),
      code: 'MISSING_REFERENCE',
      detail: 'Handler row no longer exists; handler_id set to NULL.',
      decision: 'NULLED',
    });
  }

  const badAmounts = (await connection.query<Array<{ id: number | bigint; invTotal: string }>>(
    `SELECT id, invTotal FROM ${source('casefiles')}
     WHERE invTotal IS NOT NULL AND TRIM(invTotal) <> ''
       AND REPLACE(REPLACE(TRIM(invTotal), ',', ''), ' ', '') NOT REGEXP '^-?[0-9]+(\\\\.[0-9]{1,2})?$'`,
  )) as Array<{ id: number | bigint; invTotal: string }>;
  for (const row of badAmounts) {
    await addIssue(connection, target, {
      sourceTable: 'casefiles',
      sourceId: String(row.id),
      code: 'INVALID_AMOUNT',
      detail: `invoice_total ${JSON.stringify(row.invTotal)} was not a 2-decimal amount; rounded or signed as-is.`,
      decision: 'ROUNDED',
    });
  }

  const truncated = (await connection.query<Array<{ id: number | bigint; fields: string }>>(
    `SELECT c.id,
            CONCAT_WS(', ',
              CASE WHEN CHAR_LENGTH(c.claimNo) > 60 THEN 'claim_no' END,
              CASE WHEN CHAR_LENGTH(c.insuredTel) > 40 THEN 'insured_phone' END,
              CASE WHEN CHAR_LENGTH(c.insuredDriverTel) > 40 THEN 'driver_phone' END,
              CASE WHEN CHAR_LENGTH(c.thirdPartyClaimantTel) > 40 THEN 'third_party_phone' END,
              CASE WHEN CHAR_LENGTH(c.thirdPartyClaimantSolicitor) > 160 THEN 'third_party_solicitor' END
            ) AS fields
     FROM ${source('casefiles')} c
     WHERE CHAR_LENGTH(c.claimNo) > 60
        OR CHAR_LENGTH(c.insuredTel) > 40
        OR CHAR_LENGTH(c.insuredDriverTel) > 40
        OR CHAR_LENGTH(c.thirdPartyClaimantTel) > 40
        OR CHAR_LENGTH(c.thirdPartyClaimantSolicitor) > 160`,
  )) as Array<{ id: number | bigint; fields: string }>;
  for (const row of truncated) {
    await addIssue(connection, target, {
      sourceTable: 'casefiles',
      sourceId: String(row.id),
      code: 'TRUNCATED',
      detail: `V3 text exceeded the V4 column limit and was cut: ${row.fields}.`,
      decision: 'TRUNCATED',
    });
  }

  const mismatched = (await connection.query<Array<{ id: number | bigint; refType: number; subRefType: number }>>(
    `SELECT c.id, c.refType, c.subRefType
     FROM ${source('casefiles')} c
     JOIN ${source('sub_depts')} s ON s.id = c.subRefType
     WHERE c.refType IS NOT NULL AND s.deptId <> c.refType`,
  )) as Array<{ id: number | bigint; refType: number; subRefType: number }>;
  for (const row of mismatched) {
    await addIssue(connection, target, {
      sourceTable: 'casefiles',
      sourceId: String(row.id),
      code: 'MISMATCHED_REFERENCE',
      detail: `Classification ${String(row.subRefType)} belongs to another department than ${String(row.refType)}; both kept.`,
      decision: 'PRESERVE',
    });
  }
}

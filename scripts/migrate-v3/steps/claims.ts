import { addIssue, qualified } from '../db.js';

import type { EtlConfig } from '../config.js';
import type { EtlConnection } from '../db.js';

const COMPONENTS = [
  'travMileage',
  'additional',
  'sdAndStamps',
  'medicalReport',
  'policeDoc',
  'jpjDoc',
  'misc',
  'typing',
] as const;

/**
 * Step 5: claims archive, the current claim per casefile, monthly groups and their frozen lines/notes/attachments.
 *
 * `legacy_claim` keeps every V3 row, including the one whose casefile is gone. `casefile_claim` is the latest claim per
 * casefile and is what the investigation screen edits. Section A lines are frozen only for groups that are no longer
 * drafts; a draft keeps deriving live, as V3 did. V3's group-level approval metadata goes into `legacy_approval` on the
 * seven groups that have it.
 */
export async function loadClaims(connection: EtlConnection, config: EtlConfig, tenantId: number): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);
  const tz = `'${config.sourceOffset}'`;
  const at = (column: string) => `CONVERT_TZ(${column}, ${tz}, '+00:00')`;
  const componentSum = (alias: string) =>
    COMPONENTS.map((component) => `COALESCE(${alias}.${component}, 0)`).join(' + ');

  await connection.query(
    `INSERT INTO ${target('legacy_claim')} (
       id, case_id, adjuster_id, claim_monthly_id, mileage, additional, sd_stamps, medical_report,
       police_doc, jpj_doc, misc, typing, is_approved, is_approved_by, is_approved_on,
       is_rejected_by, is_rejected_on, is_comment, claim_type, claim_status, manager_id,
       manager_approved_at, manager_comment, payroll_manager_id, payroll_approved_at, payroll_comment,
       paid_at, paid_amount, disclaimer_checked, invoice_no, invoice_total, fee_note,
       edited_by_id, edited_at, is_duplicate, duplicate_of_id, created_at, updated_at
     )
     SELECT cl.id, cl.caseId, cl.adjId, cl.claimMonthlyId, cl.travMileage, cl.additional, cl.sdAndStamps,
            cl.medicalReport, cl.policeDoc, cl.jpjDoc, cl.misc, cl.typing, cl.isApproved, cl.isApprovedBy,
            ${at('cl.isApprovedOn')}, cl.isRejectedBy, ${at('cl.isRejectedOn')}, cl.isComment, cl.claimType,
            cl.claimStatus, cl.managerId, ${at('cl.managerApprovedAt')}, cl.managerComment, cl.payrollManagerId,
            ${at('cl.payrollApprovedAt')}, cl.payrollComment, ${at('cl.paidAt')}, cl.paidAmount,
            cl.disclaimerChecked, cl.invoiceNo, cl.invoiceTotal, cl.feeNote, cl.editedById, ${at('cl.editedAt')},
            cl.isDuplicate, cl.duplicateOfId, ${at('cl.createdAt')}, ${at('cl.updatedAt')}
     FROM ${source('claims')} cl
     ORDER BY cl.id`,
  );

  const latestClaims = `FROM ${source('claims')} cl
     JOIN ${source('casefiles')} f ON f.id = cl.caseId
     WHERE cl.id = (SELECT MAX(latest.id) FROM ${source('claims')} latest WHERE latest.caseId = cl.caseId)`;

  await connection.query(
    `INSERT INTO ${target('casefile_claim')} (
       casefile_id, adjuster_id, mileage, additional, sd_stamps, medical_report, police_doc, jpj_doc,
       misc, typing, created_by, created_at, updated_at
     )
     SELECT cl.caseId, cl.adjId, COALESCE(cl.travMileage, 0), COALESCE(cl.additional, 0),
            COALESCE(cl.sdAndStamps, 0), COALESCE(cl.medicalReport, 0), COALESCE(cl.policeDoc, 0),
            COALESCE(cl.jpjDoc, 0), COALESCE(cl.misc, 0), COALESCE(cl.typing, 0), cl.adjId,
            ${at('cl.createdAt')}, ${at('cl.updatedAt')}
     ${latestClaims}
     ORDER BY cl.caseId`,
  );

  await connection.query(
    `INSERT INTO ${target('monthly_claim_group')} (
       id, tenant_id, adjuster_id, month, status, branch_id, activated_at, submitted_at,
       carried_from_month, carried_forward_at, paid_at, paid_amount, created_at, updated_at,
       row_version, legacy_approval
     )
     SELECT g.id, ?, g.adjId, g.month, g.status, g.branchId, ${at('g.activatedAt')}, ${at('g.submittedAt')},
            g.carriedFromMonth, ${at('g.carriedForwardAt')}, ${at('g.paidAt')}, g.paidAmount,
            ${at('g.createdAt')}, ${at('g.updatedAt')}, 1,
            CASE WHEN g.managerId IS NULL AND g.managerApprovedAt IS NULL AND g.managerComment IS NULL
                   AND g.payrollClerkId IS NULL AND g.payrollClerkApprovedAt IS NULL
                   AND g.payrollClerkComment IS NULL AND g.payrollManagerId IS NULL
                   AND g.payrollManagerApprovedAt IS NULL AND g.payrollManagerComment IS NULL
                 THEN NULL
                 ELSE JSON_OBJECT(
                   'manager_id', g.managerId,
                   'manager_approved_at', ${at('g.managerApprovedAt')},
                   'manager_comment', g.managerComment,
                   'payroll_clerk_id', g.payrollClerkId,
                   'payroll_clerk_approved_at', ${at('g.payrollClerkApprovedAt')},
                   'payroll_clerk_comment', g.payrollClerkComment,
                   'payroll_manager_id', g.payrollManagerId,
                   'payroll_manager_approved_at', ${at('g.payrollManagerApprovedAt')},
                   'payroll_manager_comment', g.payrollManagerComment
                 )
            END
     FROM ${source('claim_monthly')} g
     ORDER BY g.id`,
    [tenantId],
  );

  // Section A is a frozen snapshot for groups that left DRAFT. Linked claim rows are the source of truth, not today's
  // casefile amounts, so a later casefile edit cannot rewrite a submitted month.
  await connection.query(
    `INSERT INTO ${target('monthly_claim_line')} (
       group_id, casefile_id, section, source, line_type, label, rate, days, amount,
       invoice_no, invoice_amount, adj_fees, place_of_loss, created_at
     )
     SELECT cl.claimMonthlyId,
            CASE WHEN f.id IS NULL THEN NULL ELSE cl.caseId END,
            'A', 'CASEFILE', cl.claimType, NULL, NULL, NULL, ${componentSum('cl')},
            cl.invoiceNo, cl.invoiceTotal, NULL, f.placeOfLoss, ${at('cl.createdAt')}
     FROM ${source('claims')} cl
     JOIN ${source('claim_monthly')} g ON g.id = cl.claimMonthlyId
     LEFT JOIN ${source('casefiles')} f ON f.id = cl.caseId
     WHERE g.status NOT IN ('PRE-DRAFT', 'DRAFT')
     ORDER BY cl.id`,
  );

  await connection.query(
    `INSERT INTO ${target('monthly_claim_line')} (
       group_id, casefile_id, section, source, line_type, label, rate, days, amount,
       invoice_no, invoice_amount, adj_fees, place_of_loss, created_at
     )
     SELECT b.claimMonthlyId, NULL, 'B', 'MANUAL', b.type,
            NULLIF(CONCAT_WS(' / ', NULLIF(b.fileNo, ''), NULLIF(b.vehicleNo, ''), NULLIF(b.insurer, '')), ''),
            NULL, NULL, ${componentSum('b')}, b.invoiceNo, b.invAmount, b.adjFees, b.placeOfLoss,
            ${at('g.createdAt')}
     FROM ${source('claim_section_b')} b
     JOIN ${source('claim_monthly')} g ON g.id = b.claimMonthlyId
     ORDER BY b.id`,
  );

  await connection.query(
    `INSERT INTO ${target('monthly_claim_line')} (
       group_id, casefile_id, section, source, line_type, label, rate, days, amount,
       invoice_no, invoice_amount, adj_fees, place_of_loss, created_at
     )
     SELECT s.claimMonthlyId, NULL, 'C', 'DYNAMIC', s.rowType, s.label, s.rate, s.days, COALESCE(s.amount, 0),
            NULL, NULL, NULL, NULL, ${at('g.createdAt')}
     FROM ${source('claim_section_c')} s
     JOIN ${source('claim_monthly')} g ON g.id = s.claimMonthlyId
     ORDER BY s.id`,
  );

  await loadNotes(connection, config);
  await loadAttachments(connection, config);
  await loadReceipts(connection, config);
  await flagClaimIssues(connection, config);

  console.log('claims, monthly groups, lines, notes and attachments loaded');
}

async function loadNotes(connection: EtlConnection, config: EtlConfig): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);
  const tz = `'${config.sourceOffset}'`;

  await connection.query(
    `INSERT INTO ${target('monthly_claim_note')} (group_id, user_id, body, created_at)
     SELECT n.monthlyGroupId, n.userId, n.message, CONVERT_TZ(n.createdAt, ${tz}, '+00:00')
     FROM ${source('monthly_notes')} n
     JOIN ${source('claim_monthly')} g ON g.id = n.monthlyGroupId
     ORDER BY n.id`,
  );

  // A claim note has no home of its own in V4; it belongs to its claim's monthly group. The claim association is the
  // one field that cannot be represented, and it is recorded in the migration report rather than invented.
  await connection.query(
    `INSERT INTO ${target('monthly_claim_note')} (group_id, user_id, body, created_at)
     SELECT cl.claimMonthlyId, n.userId, n.message, CONVERT_TZ(n.createdAt, ${tz}, '+00:00')
     FROM ${source('claim_notes')} n
     JOIN ${source('claims')} cl ON cl.id = n.claimId
     JOIN ${source('claim_monthly')} g ON g.id = cl.claimMonthlyId
     ORDER BY n.id`,
  );
}

async function loadAttachments(connection: EtlConnection, config: EtlConfig): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);
  const tz = `'${config.sourceOffset}'`;

  await connection.query(
    `INSERT INTO ${target('monthly_claim_attachment')} (
       group_id, line_id, storage_key, original_name, mime_type, size_bytes, sha256, uploaded_by, uploaded_at
     )
     SELECT a.claimMonthlyId, NULL, a.filePath, a.fileName, a.mimeType, a.fileSize, NULL, a.uploadedBy,
            CONVERT_TZ(a.uploadedAt, ${tz}, '+00:00')
     FROM ${source('claim_attachments')} a
     JOIN ${source('claim_monthly')} g ON g.id = a.claimMonthlyId
     ORDER BY a.id`,
  );
}

async function loadReceipts(connection: EtlConnection, config: EtlConfig): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);
  const tz = `'${config.sourceOffset}'`;

  await connection.query(
    `INSERT INTO ${target('payment_receipt')} (
       id, group_id, receipt_no, amount, paid_at, paid_by, status, cancelled_at, cancel_reason, notes, created_at
     )
     SELECT r.id, r.monthlyGroupId, r.receipt_no, r.paid_amount, CONVERT_TZ(r.paid_at, ${tz}, '+00:00'),
            r.paid_by, CASE r.status WHEN 'issued' THEN 'ACTIVE' ELSE 'CANCELLED' END,
            CONVERT_TZ(r.cancelled_at, ${tz}, '+00:00'), r.cancel_reason, r.notes,
            CONVERT_TZ(r.created_at, ${tz}, '+00:00')
     FROM ${source('claim_receipts')} r
     JOIN ${source('claim_monthly')} g ON g.id = r.monthlyGroupId
     ORDER BY r.id`,
  );
}

async function flagClaimIssues(connection: EtlConnection, config: EtlConfig): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);

  const orphanClaims = (await connection.query<Array<{ id: number | bigint; caseId: number | bigint }>>(
    `SELECT cl.id, cl.caseId FROM ${source('claims')} cl
     LEFT JOIN ${source('casefiles')} f ON f.id = cl.caseId
     WHERE f.id IS NULL`,
  )) as Array<{ id: number | bigint; caseId: number | bigint }>;
  for (const row of orphanClaims) {
    await addIssue(connection, target, {
      sourceTable: 'claims',
      sourceId: String(row.id),
      code: 'MISSING_REFERENCE',
      detail: `Casefile ${String(row.caseId)} no longer exists; archived in legacy_claim, not promoted to casefile_claim.`,
      decision: 'ARCHIVED_ONLY',
    });
  }

  const orphanNotes = (await connection.query<Array<{ id: number | bigint; monthlyGroupId: number | bigint }>>(
    `SELECT n.id, n.monthlyGroupId FROM ${source('monthly_notes')} n
     LEFT JOIN ${source('claim_monthly')} g ON g.id = n.monthlyGroupId
     WHERE g.id IS NULL`,
  )) as Array<{ id: number | bigint; monthlyGroupId: number | bigint }>;
  for (const row of orphanNotes) {
    await addIssue(connection, target, {
      sourceTable: 'monthly_notes',
      sourceId: String(row.id),
      code: 'MISSING_REFERENCE',
      detail: `Monthly group ${String(row.monthlyGroupId)} no longer exists; note not imported.`,
      decision: 'QUARANTINE',
    });
  }

  const claimNotes = await connection.query<Array<{ value: number | bigint }>>(
    `SELECT COUNT(*) AS value FROM ${source('claim_notes')} n
     LEFT JOIN ${source('claims')} cl ON cl.id = n.claimId
     LEFT JOIN ${source('claim_monthly')} g ON g.id = cl.claimMonthlyId
     WHERE g.id IS NULL`,
  );
  const lostClaimNotes = Number(claimNotes[0]?.value ?? 0);
  if (lostClaimNotes > 0) {
    await addIssue(connection, target, {
      sourceTable: 'claim_notes',
      sourceId: null,
      code: 'MISSING_REFERENCE',
      detail: `${String(lostClaimNotes)} claim notes have no monthly group and were not imported.`,
      decision: 'QUARANTINE',
    });
  }
}

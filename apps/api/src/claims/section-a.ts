import { buildReference } from '../casefiles/store.js';
import { Prisma } from '../generated/prisma/client.js';

import type { PrismaClient } from '../generated/prisma/client.js';
import type { ClaimLine } from '@aasb/contracts';

/**
 * Section A is the claimable work for one adjuster and invoice month. V3 derived it from casefiles with `dateFinal` in
 * the month and `fileStatus IN ('INFI','DISP','PDISP','CLO')` (SRS 03.11). V4 keeps that rule, but freezes the rows into
 * `monthly_claim_line` when the group is submitted, so a later casefile edit cannot rewrite an approved month.
 */
export const CLAIMABLE_PHASES = ['INVOICING', 'DISPATCH', 'CLOSED'] as const;

const COMPONENTS = [
  'mileage',
  'additional',
  'sd_stamps',
  'medical_report',
  'police_doc',
  'jpj_doc',
  'misc',
  'typing',
] as const;

export type SectionAFile = {
  id: bigint;
  created_at: Date;
  vehicle_no: string | null;
  invoice_no: string | null;
  invoice_total: Prisma.Decimal | null;
  invoice_fee_note: string | null;
  place_of_loss: string | null;
  department: { name: string } | null;
  file_classification: { code: string } | null;
  branch: { code: string } | null;
  insurer: { name: string } | null;
  claim: {
    created_at: Date;
    mileage: Prisma.Decimal;
    additional: Prisma.Decimal;
    sd_stamps: Prisma.Decimal;
    medical_report: Prisma.Decimal;
    police_doc: Prisma.Decimal;
    jpj_doc: Prisma.Decimal;
    misc: Prisma.Decimal;
    typing: Prisma.Decimal;
  } | null;
};

export type SectionADerivation = {
  /** Line DTOs for the detail screen; ids are null until the group is submitted. */
  lines: ClaimLine[];
  /** Rows ready for `monthly_claim_line.createMany` when the group moves out of DRAFT. */
  rows: Array<{
    casefile_id: bigint;
    section: 'A';
    source: 'CASEFILE';
    line_type: null;
    label: null;
    rate: null;
    days: null;
    amount: string;
    invoice_no: string | null;
    invoice_amount: string | null;
    adj_fees: string | null;
    place_of_loss: string | null;
    claim_type: string | null;
    file_no: string | null;
    vehicle_no: string | null;
    insurer_name: string | null;
    trav_mileage: string;
    additional: string;
    sd_stamps: string;
    medical_report: string;
    police_doc: string;
    jpj_doc: string;
    misc: string;
    typing: string;
    created_at: Date;
  }>;
};

function monthBounds(month: string): { start: Date; next: Date } {
  const start = new Date(`${month}-01T00:00:00.000Z`);
  const next = new Date(start);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { start, next };
}

function claimTotal(claim: NonNullable<SectionAFile['claim']>): string {
  let total = new Prisma.Decimal(0);
  for (const field of COMPONENTS) total = total.plus(claim[field]);
  return total.toFixed(2);
}

export async function deriveSectionA(
  prisma: PrismaClient,
  group: { id: bigint; tenant_id: bigint; adjuster_id: bigint; month: string },
): Promise<SectionADerivation> {
  const { start, next } = monthBounds(group.month);

  const files = await prisma.casefile.findMany({
    where: {
      tenant_id: group.tenant_id,
      deleted_at: null,
      phase: { in: [...CLAIMABLE_PHASES] },
      invoiced_at: { gte: start, lt: next },
      claim: { is: { adjuster_id: group.adjuster_id } },
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      created_at: true,
      vehicle_no: true,
      invoice_no: true,
      invoice_total: true,
      invoice_fee_note: true,
      place_of_loss: true,
      department: { select: { name: true } },
      file_classification: { select: { code: true } },
      branch: { select: { code: true } },
      insurer: { select: { name: true } },
      claim: {
        select: {
          created_at: true,
          mileage: true,
          additional: true,
          sd_stamps: true,
          medical_report: true,
          police_doc: true,
          jpj_doc: true,
          misc: true,
          typing: true,
        },
      },
    },
  });

  const lines: ClaimLine[] = [];
  const rows: SectionADerivation['rows'] = [];

  for (const file of files) {
    if (!file.claim) continue;

    const amount = claimTotal(file.claim);
    const invoiceAmount = file.invoice_total === null ? null : file.invoice_total.toFixed(2);
    const adjFees =
      file.invoice_fee_note && /^\d+(\.\d{1,2})?$/.test(file.invoice_fee_note.trim())
        ? Number(file.invoice_fee_note).toFixed(2)
        : null;
    const claimType = [file.department?.name, file.file_classification?.code].filter(Boolean).join('/') || null;
    const reference = buildReference({
      id: file.id,
      created_at: file.created_at,
      departmentName: file.department?.name ?? null,
      classificationCode: file.file_classification?.code ?? null,
      branchCode: file.branch?.code ?? null,
    });

    lines.push({
      id: null,
      group_id: Number(group.id),
      casefile_id: Number(file.id),
      casefile_reference: reference,
      section: 'A',
      source: 'CASEFILE',
      line_type: null,
      label: null,
      rate: null,
      days: null,
      amount,
      invoice_no: file.invoice_no,
      invoice_amount: invoiceAmount,
      adj_fees: adjFees,
      place_of_loss: file.place_of_loss,
      claim_type: claimType,
      file_no: String(file.id),
      vehicle_no: file.vehicle_no,
      insurer_name: file.insurer?.name ?? null,
      trav_mileage: file.claim.mileage.toFixed(2),
      additional: file.claim.additional.toFixed(2),
      sd_stamps: file.claim.sd_stamps.toFixed(2),
      medical_report: file.claim.medical_report.toFixed(2),
      police_doc: file.claim.police_doc.toFixed(2),
      jpj_doc: file.claim.jpj_doc.toFixed(2),
      misc: file.claim.misc.toFixed(2),
      typing: file.claim.typing.toFixed(2),
      original_group_id: null,
      original_line_id: null,
      moved_from_group_id: null,
      moved_to_group_id: null,
      edit_reason: null,
    });

    rows.push({
      casefile_id: file.id,
      section: 'A',
      source: 'CASEFILE',
      line_type: null,
      label: null,
      rate: null,
      days: null,
      amount,
      invoice_no: file.invoice_no,
      invoice_amount: invoiceAmount,
      adj_fees: adjFees,
      place_of_loss: file.place_of_loss,
      claim_type: claimType,
      file_no: String(file.id),
      vehicle_no: file.vehicle_no,
      insurer_name: file.insurer?.name ?? null,
      trav_mileage: file.claim.mileage.toFixed(2),
      additional: file.claim.additional.toFixed(2),
      sd_stamps: file.claim.sd_stamps.toFixed(2),
      medical_report: file.claim.medical_report.toFixed(2),
      police_doc: file.claim.police_doc.toFixed(2),
      jpj_doc: file.claim.jpj_doc.toFixed(2),
      misc: file.claim.misc.toFixed(2),
      typing: file.claim.typing.toFixed(2),
      created_at: file.claim.created_at,
    });
  }

  return { lines, rows };
}

/**
 * Materialise any newly invoiced casefiles for a draft/forecast group. Existing lines are never touched, so an adjuster
 * correction survives the next sync. The caller reads the stored lines afterwards.
 */
export async function syncSectionA(
  prisma: PrismaClient,
  group: { id: bigint; tenant_id: bigint; adjuster_id: bigint; month: string },
): Promise<{ added: number }> {
  const existing = await prisma.monthlyClaimLine.findMany({
    where: { group_id: group.id, section: 'A' },
    select: { casefile_id: true },
  });
  const have = new Set(existing.flatMap((line) => (line.casefile_id === null ? [] : [String(line.casefile_id)])));
  const derived = await deriveSectionA(prisma, group);
  const missing = derived.rows.filter((row) => !have.has(String(row.casefile_id)));

  if (missing.length > 0) {
    await prisma.monthlyClaimLine.createMany({
      data: missing.map((row) => ({ ...row, group_id: group.id })),
    });
  }

  return { added: missing.length };
}

import { Prisma } from '../generated/prisma/client.js';
import { AppError } from '../http/errors.js';

import { runClaimCalendarForTenant } from './calendar.js';
import { CLAIM_REVIEWER_PERMISSIONS, createClaimMessage } from './messages.js';
import { resolveClaimTransition } from './rules.js';
import { claimScopeWhere, hasClaimOverride } from './scope.js';
import { syncSectionA } from './section-a.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type {
  CancelReceiptRequest,
  ClaimAttachment,
  ClaimCreate,
  ClaimCreateResult,
  ClaimHoldRelease,
  ClaimHoldRequest,
  ClaimLineTransferRequest,
  ClaimLineTransferResult,
  ClaimMessage,
  ClaimMessageCreate,
  ClaimNote,
  ClaimNoteCreate,
  ClaimReceipt,
  ClaimRowVersionResult,
  ClaimSectionAUpdate,
  ClaimSectionBFullUpdate,
  ClaimSectionBUpdate,
  ClaimSectionCFullUpdate,
  ClaimSectionCUpdate,
  ClaimTransitionRequest,
  ClaimTransitionResult,
  ClaimGroupStatus,
  ClaimHistoryPurge,
  ClaimHistoryPurgeResult,
  RecordReceiptRequest,
} from '@aasb/contracts';

type Tx = Prisma.TransactionClient;

/** Metadata the upload route hands to the command after it has written the bytes. */
export type ClaimAttachmentInput = {
  kind: 'CLAIM_DOC' | 'PAYMENT_PROOF';
  category: string | null;
  line_id: number | null;
  storage_key: string;
  original_name: string;
  mime_type: string | null;
  size_bytes: number;
  sha256: string;
};

export type ClaimCommandService = {
  create(auth: AuthContext, input: ClaimCreate, correlationId: string): Promise<ClaimCreateResult>;
  purgeHistory(auth: AuthContext, input: ClaimHistoryPurge): Promise<ClaimHistoryPurgeResult>;
  activate(auth: AuthContext, id: bigint, correlationId: string): Promise<ClaimRowVersionResult>;
  transition(
    auth: AuthContext,
    id: bigint,
    input: ClaimTransitionRequest,
    correlationId: string,
  ): Promise<ClaimTransitionResult>;
  updateSectionA(
    auth: AuthContext,
    id: bigint,
    input: ClaimSectionAUpdate,
    correlationId: string,
  ): Promise<ClaimRowVersionResult>;
  replaceSectionBFull(
    auth: AuthContext,
    id: bigint,
    input: ClaimSectionBFullUpdate,
    correlationId: string,
  ): Promise<ClaimRowVersionResult>;
  replaceSectionCFull(
    auth: AuthContext,
    id: bigint,
    input: ClaimSectionCFullUpdate,
    correlationId: string,
  ): Promise<ClaimRowVersionResult>;
  replaceSectionB(
    auth: AuthContext,
    id: bigint,
    input: ClaimSectionBUpdate,
    correlationId: string,
  ): Promise<ClaimRowVersionResult>;
  replaceSectionC(
    auth: AuthContext,
    id: bigint,
    input: ClaimSectionCUpdate,
    correlationId: string,
  ): Promise<ClaimRowVersionResult>;
  addNote(auth: AuthContext, id: bigint, input: ClaimNoteCreate, correlationId: string): Promise<ClaimNote>;
  addMessage(auth: AuthContext, id: bigint, input: ClaimMessageCreate, correlationId: string): Promise<ClaimMessage>;
  setHold(
    auth: AuthContext,
    id: bigint,
    input: ClaimHoldRequest,
    correlationId: string,
  ): Promise<ClaimRowVersionResult>;
  releaseHold(
    auth: AuthContext,
    id: bigint,
    input: ClaimHoldRelease,
    correlationId: string,
  ): Promise<ClaimRowVersionResult>;
  transferLines(
    auth: AuthContext,
    id: bigint,
    input: ClaimLineTransferRequest,
    correlationId: string,
  ): Promise<ClaimLineTransferResult>;
  addAttachment(
    auth: AuthContext,
    id: bigint,
    input: ClaimAttachmentInput,
    correlationId: string,
  ): Promise<ClaimAttachment>;
  deleteAttachment(auth: AuthContext, id: bigint, attachmentId: bigint, correlationId: string): Promise<void>;
  recordReceipt(
    auth: AuthContext,
    id: bigint,
    input: RecordReceiptRequest,
    correlationId: string,
  ): Promise<ClaimReceipt>;
  cancelReceipt(
    auth: AuthContext,
    id: bigint,
    receiptId: bigint,
    input: CancelReceiptRequest,
    correlationId: string,
  ): Promise<ClaimReceipt>;
};

const EDITABLE_STATUSES: readonly string[] = ['PRE-DRAFT', 'DRAFT'];

function displayName(user: { username: string | null; full_name: string }): string {
  return user.username?.trim() || user.full_name;
}

async function visibleGroup(prisma: PrismaClient | Tx, auth: AuthContext, id: bigint) {
  const group = await prisma.monthlyClaimGroup.findFirst({
    where: { id, tenant_id: auth.tenant_id, ...claimScopeWhere(auth) },
    select: {
      id: true,
      tenant_id: true,
      adjuster_id: true,
      month: true,
      processing_month: true,
      status: true,
      correction_open: true,
      returned_from: true,
      hold_until: true,
      row_version: true,
    },
  });
  if (!group) throw AppError.notFound('Monthly claim group not found');
  return { ...group, status: group.status as ClaimGroupStatus };
}

/** Receipt numbers are global and sequential per calendar year, matching the V3 `RCP-YYYY-NNNNN` shape. */
async function nextReceiptNo(tx: Tx, paidAt: Date): Promise<string> {
  const year = new Date(paidAt.getTime() + 8 * 3600_000).getUTCFullYear();
  const prefix = `RCP-${String(year)}-`;
  const last = await tx.paymentReceipt.findFirst({
    where: { receipt_no: { startsWith: prefix } },
    orderBy: { receipt_no: 'desc' },
    select: { receipt_no: true },
  });
  const next = last ? Number(last.receipt_no.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(next).padStart(5, '0')}`;
}

function currentInvoiceMonth(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  return `${year}-${month}`;
}

function nextMonth(month: string): string {
  const start = new Date(`${month}-01T00:00:00.000Z`);
  start.setUTCMonth(start.getUTCMonth() + 1);
  return start.toISOString().slice(0, 7);
}

/** Day N at 00:01 Kuala Lumpur. */
function stageDueAt(month: string, day: number): Date {
  return new Date(`${month}-${String(day).padStart(2, '0')}T00:01:00+08:00`);
}

const DEFAULT_CORRECTION_HOURS = 24;
const REVIEW_STATUSES: ReadonlySet<string> = new Set(['MANAGER_REVIEW', 'PAYROLL_CLERK_REVIEW']);

/** The configured correction window; one working day by default. */
async function loadCorrectionHours(tx: Tx, tenantId: bigint): Promise<number> {
  const row = await tx.setting.findFirst({
    where: { tenant_id: tenantId, key: 'claims.correction_hours' },
    select: { value: true },
  });
  const raw = row?.value;
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  return Number.isFinite(value) && value >= 1 && value <= 720 ? Math.trunc(value) : DEFAULT_CORRECTION_HOURS;
}

function hoursFrom(now: Date, hours: number): Date {
  return new Date(now.getTime() + hours * 3600_000);
}

export type ClaimTransitionPlan = {
  /** Where the group actually goes. A correction resubmission returns to the stage that unlocked it. */
  target: ClaimGroupStatus;
  /** The reviewer is reopening the draft and starting the correction window. */
  openingCorrection: boolean;
  /** The adjuster is resubmitting a corrected draft to the stage that asked for it. */
  resubmittingCorrection: boolean;
};

/** Section C: accommodation is rate × days; a travel advance is always stored negative. */
export function normalizeSectionCAmount(row: {
  line_type: string;
  amount: string;
  rate?: string | undefined;
  days?: string | undefined;
}): string {
  if (row.line_type === 'ACCOMODATION' && row.rate && row.days) {
    return new Prisma.Decimal(row.rate).times(new Prisma.Decimal(row.days)).toFixed(2);
  }
  if (row.line_type === 'ADVANCE') {
    return new Prisma.Decimal(row.amount).abs().negated().toFixed(2);
  }
  return row.amount;
}

/**
 * A correction is a round trip: a manager or payroll clerk reopens DRAFT, and the adjuster's normal submit returns the
 * group to the stage that asked for it. This keeps the state machine in `rules.ts` small while still recording the
 * exact return stage on the group.
 */
export function planClaimTransition(
  group: { status: ClaimGroupStatus; correction_open: boolean; returned_from: string | null },
  requested: ClaimGroupStatus,
): ClaimTransitionPlan {
  if (requested === 'DRAFT' && REVIEW_STATUSES.has(group.status)) {
    return { target: 'DRAFT', openingCorrection: true, resubmittingCorrection: false };
  }
  if (
    group.status === 'DRAFT' &&
    group.correction_open &&
    group.returned_from !== null &&
    REVIEW_STATUSES.has(group.returned_from) &&
    requested === 'MANAGER_REVIEW'
  ) {
    return {
      target: group.returned_from as ClaimGroupStatus,
      openingCorrection: false,
      resubmittingCorrection: true,
    };
  }
  return { target: requested, openingCorrection: false, resubmittingCorrection: false };
}

const HOLD_PERMISSIONS = [
  'claim.review.manager',
  'claim.review.payroll_clerk',
  'claim.review.payroll_manager',
] as const;
const HOLDABLE_STATUSES: ReadonlySet<string> = new Set([
  'MANAGER_REVIEW',
  'MANAGER_APPROVED',
  'PAYROLL_CLERK_REVIEW',
  'PAYROLL_CLERK_APPROVED',
  'PAYROLL_MANAGER_REVIEW',
]);
const MAX_HOLD_DAYS = 90;

function canManageHold(auth: AuthContext): boolean {
  return hasClaimOverride(auth) || HOLD_PERMISSIONS.some((permission) => auth.permissions.includes(permission));
}

const PROOF_PERMISSIONS = [
  'claim.pay',
  'claim.review.payroll_manager',
  'claim.review.payroll_clerk',
  'claim.review.manager',
] as const;

function canManageProof(auth: AuthContext): boolean {
  return hasClaimOverride(auth) || PROOF_PERMISSIONS.some((permission) => auth.permissions.includes(permission));
}

const COMPONENTS = [
  'trav_mileage',
  'additional',
  'sd_stamps',
  'medical_report',
  'police_doc',
  'jpj_doc',
  'misc',
  'typing',
] as const;

type Components = Record<(typeof COMPONENTS)[number], string>;

function componentTotal(components: Components): string {
  let total = new Prisma.Decimal(0);
  for (const component of COMPONENTS) total = total.plus(components[component]);
  return total.toFixed(2);
}

function parseAdjFees(note: string | null): string | null {
  if (!note) return null;
  const value = note.trim();
  return /^\d+(\.\d{1,2})?$/.test(value) ? Number(value).toFixed(2) : null;
}

/** Section B/C edits by stage. Section A is handled separately and only for the adjuster. */
function canEditBc(auth: AuthContext, group: { status: ClaimGroupStatus; adjuster_id: bigint }): boolean {
  if (hasClaimOverride(auth)) return true;
  if (group.adjuster_id === auth.user_id && (group.status === 'PRE-DRAFT' || group.status === 'DRAFT')) return true;
  if (
    auth.permissions.includes('claim.review.manager') &&
    (group.status === 'MANAGER_REVIEW' || group.status === 'MANAGER_APPROVED')
  ) {
    return true;
  }
  if (
    auth.permissions.includes('claim.review.payroll_clerk') &&
    (group.status === 'PAYROLL_CLERK_REVIEW' || group.status === 'PAYROLL_CLERK_APPROVED')
  ) {
    return true;
  }
  return false;
}

async function receiptDto(
  tx: PrismaClient | Tx,
  receipt: {
    id: bigint;
    receipt_no: string;
    amount: Prisma.Decimal;
    paid_at: Date;
    paid_by: bigint;
    status: string;
    cancelled_at: Date | null;
    cancel_reason: string | null;
    notes: string | null;
    created_at: Date;
  },
): Promise<ClaimReceipt> {
  const payer = await tx.user.findUnique({
    where: { id: receipt.paid_by },
    select: { username: true, full_name: true },
  });
  return {
    id: Number(receipt.id),
    receipt_no: receipt.receipt_no,
    amount: receipt.amount.toFixed(2),
    paid_at: receipt.paid_at.toISOString(),
    paid_by: Number(receipt.paid_by),
    paid_by_name: payer ? displayName(payer) : `User ${String(receipt.paid_by)}`,
    status: receipt.status as 'ACTIVE' | 'CANCELLED',
    cancelled_at: receipt.cancelled_at?.toISOString() ?? null,
    cancel_reason: receipt.cancel_reason,
    notes: receipt.notes,
    created_at: receipt.created_at.toISOString(),
  };
}

export function createClaimCommandService(prisma: PrismaClient): ClaimCommandService {
  return {
    async create(auth, input, correlationId) {
      if (!auth.permissions.includes('claim.admin.override')) {
        throw AppError.forbidden('Missing permission: claim.admin.override');
      }
      const manualSetting = await prisma.setting.findFirst({
        where: { tenant_id: auth.tenant_id, key: 'claims.allow_manual_group' },
        select: { value: true },
      });
      if (manualSetting?.value !== true) {
        throw AppError.forbidden('Manual claim-group creation is disabled in claim settings.');
      }

      const adjusterId = input.adjuster_id === undefined ? auth.user_id : BigInt(input.adjuster_id);
      if (adjusterId !== auth.user_id && !auth.permissions.includes('claim.read.all')) {
        throw AppError.forbidden('Only a claims reader may create a group for another adjuster');
      }

      const adjuster = await prisma.user.findFirst({
        where: { id: adjusterId, tenant_id: auth.tenant_id, is_active: true, deleted_at: null },
        select: {
          id: true,
          user_branches: { select: { branch_id: true }, orderBy: { branch_id: 'asc' }, take: 1 },
          user_roles: { select: { role: { select: { code: true } } } },
        },
      });
      if (!adjuster) throw AppError.notFound('Adjuster not found');
      if (!adjuster.user_roles.some((row) => row.role.code === 'adjuster')) {
        throw AppError.businessRule('The selected user does not hold the adjuster role.');
      }

      const existing = await prisma.monthlyClaimGroup.findFirst({
        where: { tenant_id: auth.tenant_id, adjuster_id: adjusterId, month: input.month },
        select: { id: true },
      });
      if (existing) {
        throw AppError.businessRule(`A claim group already exists for ${input.month}.`);
      }

      const currentMonth = currentInvoiceMonth();
      if (input.month > currentMonth) {
        throw AppError.businessRule('A claim group cannot be created for a future invoice month.');
      }
      const status: ClaimGroupStatus = input.month === currentMonth ? 'PRE-DRAFT' : 'DRAFT';
      const processingMonth = nextMonth(input.month);

      return prisma.$transaction(async (tx) => {
        const group = await tx.monthlyClaimGroup.create({
          data: {
            tenant_id: auth.tenant_id,
            adjuster_id: adjusterId,
            month: input.month,
            processing_month: processingMonth,
            status,
            branch_id: adjuster.user_branches[0]?.branch_id ?? null,
            activated_at: status === 'DRAFT' ? new Date() : null,
            stage_due_at: status === 'DRAFT' ? stageDueAt(processingMonth, 6) : null,
          },
          select: { id: true, adjuster_id: true, month: true, status: true, row_version: true },
        });

        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: group.id,
            event_code: 'CLAIM_GROUP_CREATED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: { month: input.month, adjuster_id: Number(adjusterId) },
            correlation_id: correlationId,
          },
        });

        return {
          id: Number(group.id),
          adjuster_id: Number(group.adjuster_id),
          month: group.month as ClaimCreateResult['month'],
          status: group.status as ClaimCreateResult['status'],
          row_version: group.row_version,
        };
      });
    },

    async purgeHistory(auth, input) {
      if (!auth.permissions.includes('claim.admin.override')) {
        throw AppError.forbidden('Missing permission: claim.admin.override');
      }
      const current = currentInvoiceMonth();
      if (input.before > current) {
        throw AppError.businessRule('The history cutoff cannot be later than the current invoice month.');
      }

      const where = { tenant_id: auth.tenant_id, month: { lt: input.before } };
      const groups = await prisma.monthlyClaimGroup.count({ where });
      if (groups === 0) return { before: input.before, groups: 0 };

      await prisma.$transaction(async (tx) => {
        const deleted = await tx.monthlyClaimGroup.deleteMany({ where });
        await tx.auditEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            actor_user_id: auth.user_id,
            action: 'CLAIM_HISTORY_PURGED',
            entity_type: 'monthly_claim_group',
            after: { before: input.before, groups: deleted.count },
          },
        });
      });

      return { before: input.before, groups };
    },

    async activate(auth, id, correlationId) {
      if (!auth.permissions.includes('claim.admin.override')) {
        throw AppError.forbidden('Missing permission: claim.admin.override');
      }

      return prisma.$transaction(async (tx) => {
        const group = await visibleGroup(tx, auth, id);
        if (group.status !== 'PRE-DRAFT') {
          throw AppError.invalidTransition('Only a PRE-DRAFT group can be activated.');
        }

        await syncSectionA(tx as unknown as PrismaClient, group);
        const processingMonth = group.processing_month ?? nextMonth(group.month);
        const now = new Date();
        const updated = await tx.monthlyClaimGroup.update({
          where: { id },
          data: {
            status: 'DRAFT',
            processing_month: processingMonth,
            activated_at: now,
            stage_due_at: stageDueAt(processingMonth, 6),
            row_version: { increment: 1 },
          },
          select: { row_version: true },
        });

        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: id,
            event_code: 'CLAIM_ACTIVATED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: { from: 'PRE-DRAFT', to: 'DRAFT', processing_month: processingMonth },
            correlation_id: correlationId,
          },
        });

        return { id: Number(id), row_version: updated.row_version };
      });
    },

    async updateSectionA(auth, id, input, correlationId) {
      return prisma.$transaction(async (tx) => {
        const group = await visibleGroup(tx, auth, id);
        const override = hasClaimOverride(auth);
        if (!EDITABLE_STATUSES.includes(group.status)) {
          throw AppError.businessRule('Section A can only change while the group is a draft.');
        }
        if (group.adjuster_id !== auth.user_id && !override) {
          throw AppError.forbidden('Only the adjuster who owns the group can change Section A.');
        }
        if (!auth.permissions.includes('claim.submit') && !override) {
          throw AppError.forbidden('Missing permission: claim.submit');
        }

        const now = new Date();
        for (const row of input.rows) {
          const line = await tx.monthlyClaimLine.findFirst({
            where: { id: BigInt(row.line_id), group_id: id, section: 'A' },
            select: { id: true },
          });
          if (!line) throw AppError.notFound(`Section A line ${String(row.line_id)} not found`);

          await tx.monthlyClaimLine.update({
            where: { id: line.id },
            data: {
              trav_mileage: row.trav_mileage,
              additional: row.additional,
              sd_stamps: row.sd_stamps,
              medical_report: row.medical_report,
              police_doc: row.police_doc,
              jpj_doc: row.jpj_doc,
              misc: row.misc,
              typing: row.typing,
              amount: componentTotal(row),
              edit_reason: row.reason ?? null,
              edited_by: auth.user_id,
              edited_at: now,
            },
          });
        }

        const updated = await tx.monthlyClaimGroup.update({
          where: { id },
          data: { row_version: { increment: 1 } },
          select: { row_version: true },
        });
        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: id,
            event_code: 'CLAIM_SECTION_A_UPDATED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: { rows: input.rows.length },
            correlation_id: correlationId,
          },
        });

        return { id: Number(id), row_version: updated.row_version };
      });
    },

    async replaceSectionBFull(auth, id, input, correlationId) {
      return prisma.$transaction(async (tx) => {
        const group = await visibleGroup(tx, auth, id);
        if (!canEditBc(auth, group)) {
          throw AppError.forbidden('You cannot change Section B at this stage.');
        }

        const seen = new Set<number>();
        for (const row of input.rows) {
          if (seen.has(row.casefile_id)) {
            throw AppError.businessRule('The same casefile cannot appear twice in Section B.');
          }
          seen.add(row.casefile_id);
        }

        const now = new Date();
        const data = [];
        for (const row of input.rows) {
          const file = await tx.casefile.findFirst({
            where: { id: BigInt(row.casefile_id), tenant_id: auth.tenant_id, deleted_at: null },
            select: {
              id: true,
              vehicle_no: true,
              invoice_no: true,
              invoice_total: true,
              invoice_fee_note: true,
              place_of_loss: true,
              department: { select: { name: true } },
              file_classification: { select: { code: true } },
              insurer: { select: { name: true } },
            },
          });
          if (!file) throw AppError.notFound(`Casefile ${String(row.casefile_id)} not found`);

          const previous = await tx.monthlyClaimLine.findFirst({
            where: { casefile_id: file.id, group_id: { not: id } },
            orderBy: { id: 'desc' },
            select: { group_id: true, id: true },
          });

          data.push({
            group_id: id,
            casefile_id: file.id,
            section: 'B',
            source: 'MANUAL',
            line_type: null,
            label: null,
            rate: null,
            days: null,
            amount: componentTotal(row),
            invoice_no: file.invoice_no,
            invoice_amount: file.invoice_total?.toFixed(2) ?? null,
            adj_fees: parseAdjFees(file.invoice_fee_note),
            place_of_loss: file.place_of_loss,
            claim_type: [file.department?.name, file.file_classification?.code].filter(Boolean).join('/') || null,
            file_no: String(file.id),
            vehicle_no: file.vehicle_no,
            insurer_name: file.insurer?.name ?? null,
            trav_mileage: row.trav_mileage,
            additional: row.additional,
            sd_stamps: row.sd_stamps,
            medical_report: row.medical_report,
            police_doc: row.police_doc,
            jpj_doc: row.jpj_doc,
            misc: row.misc,
            typing: row.typing,
            original_group_id: previous?.group_id ?? null,
            original_line_id: previous?.id ?? null,
            edit_reason: row.reason ?? null,
            edited_by: auth.user_id,
            edited_at: now,
          });
        }

        await tx.monthlyClaimLine.deleteMany({ where: { group_id: id, section: 'B', moved_to_group_id: null } });
        if (data.length > 0) await tx.monthlyClaimLine.createMany({ data });

        const updated = await tx.monthlyClaimGroup.update({
          where: { id },
          data: { row_version: { increment: 1 } },
          select: { row_version: true },
        });
        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: id,
            event_code: 'CLAIM_SECTION_B_UPDATED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: { rows: data.length },
            correlation_id: correlationId,
          },
        });
        return { id: Number(id), row_version: updated.row_version };
      });
    },

    async replaceSectionCFull(auth, id, input, correlationId) {
      return prisma.$transaction(async (tx) => {
        const group = await visibleGroup(tx, auth, id);
        if (!canEditBc(auth, group)) {
          throw AppError.forbidden('You cannot change Section C at this stage.');
        }

        await tx.monthlyClaimLine.deleteMany({ where: { group_id: id, section: 'C' } });
        if (input.rows.length > 0) {
          await tx.monthlyClaimLine.createMany({
            data: input.rows.map((row) => ({
              group_id: id,
              casefile_id: null,
              section: 'C',
              source: 'DYNAMIC',
              line_type: row.line_type,
              label: row.label ?? null,
              rate: row.rate ?? null,
              days: row.days ?? null,
              amount: normalizeSectionCAmount(row),
              invoice_no: null,
              invoice_amount: null,
              adj_fees: null,
              place_of_loss: null,
              claim_type: null,
              file_no: null,
              vehicle_no: null,
              insurer_name: null,
              trav_mileage: '0.00',
              additional: '0.00',
              sd_stamps: '0.00',
              medical_report: '0.00',
              police_doc: '0.00',
              jpj_doc: '0.00',
              misc: '0.00',
              typing: '0.00',
              edited_by: auth.user_id,
              edited_at: new Date(),
            })),
          });
        }

        const updated = await tx.monthlyClaimGroup.update({
          where: { id },
          data: { row_version: { increment: 1 } },
          select: { row_version: true },
        });
        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: id,
            event_code: 'CLAIM_SECTION_C_UPDATED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: { rows: input.rows.length },
            correlation_id: correlationId,
          },
        });
        return { id: Number(id), row_version: updated.row_version };
      });
    },

    async transition(auth, id, input, correlationId) {
      return prisma.$transaction(async (tx) => {
        const group = await visibleGroup(tx, auth, id);
        if (group.row_version !== input.expected_version) throw AppError.staleVersion();

        const plan = planClaimTransition(group, input.status);
        const { rule, override } = resolveClaimTransition(auth, group, input.status);
        const comment = input.comment?.trim() || null;
        const reason = input.reason?.trim() || null;

        if (rule.requiresComment === true && comment === null) {
          throw AppError.businessRule('A comment is required for this action.');
        }
        if (override && reason === null) {
          throw AppError.businessRule('An override reason is required.');
        }
        if (input.status === 'PAID' && input.paid_amount === undefined) {
          throw AppError.businessRule('A paid amount is required.');
        }

        const now = new Date();
        const correctionHours =
          plan.openingCorrection || plan.resubmittingCorrection ? await loadCorrectionHours(tx, auth.tenant_id) : null;

        if (group.status === 'DRAFT' && input.status === 'MANAGER_REVIEW') {
          await syncSectionA(tx as unknown as PrismaClient, group);
        }

        const data: Prisma.MonthlyClaimGroupUncheckedUpdateInput = {
          status: plan.target,
          row_version: { increment: 1 },
        };
        if (group.status === 'PRE-DRAFT' && plan.target === 'DRAFT') data.activated_at = now;
        if (group.status === 'DRAFT' && input.status === 'MANAGER_REVIEW') data.submitted_at = now;
        if (plan.openingCorrection && correctionHours !== null) {
          data.correction_open = true;
          data.returned_from = group.status;
          data.return_reason = comment;
          data.unlocked_by = auth.user_id;
          data.unlocked_at = now;
          data.stage_due_at = hoursFrom(now, correctionHours);
          data.hold_until = null;
        }
        if (plan.resubmittingCorrection && correctionHours !== null) {
          data.correction_open = false;
          data.returned_from = null;
          data.return_reason = null;
          data.stage_due_at = hoursFrom(now, correctionHours);
        }
        if (plan.target === 'PENDING') {
          data.carried_forward_at = now;
          data.carried_from_month = group.month;
        }
        if (plan.target === 'PAID') {
          data.paid_at = now;
          data.paid_amount = input.paid_amount ?? '0.00';
        }

        await tx.monthlyClaimGroup.update({ where: { id }, data });

        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: id,
            event_code: plan.openingCorrection
              ? 'CLAIM_UNLOCKED'
              : plan.resubmittingCorrection
                ? 'CLAIM_RESUBMITTED'
                : 'CLAIM_STATUS_CHANGED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: {
              from: group.status,
              to: plan.target,
              comment,
              reason,
              override,
              ...(plan.openingCorrection ? { correction_hours: correctionHours } : {}),
            },
            correlation_id: correlationId,
          },
        });

        // A correction is also a targeted message to the adjuster, shown on the claim and emailed by the outbox.
        if (plan.openingCorrection && comment !== null && group.adjuster_id !== auth.user_id) {
          await createClaimMessage(tx, {
            tenantId: auth.tenant_id,
            groupId: id,
            groupMonth: group.month,
            fromUserId: auth.user_id,
            toUserId: group.adjuster_id,
            section: null,
            lineId: null,
            body: comment,
          });
        }

        if (plan.target === 'PAID' && input.paid_amount !== undefined) {
          const receiptNo = await nextReceiptNo(tx, now);
          const receipt = await tx.paymentReceipt.create({
            data: {
              group_id: id,
              receipt_no: receiptNo,
              amount: input.paid_amount,
              paid_at: now,
              paid_by: auth.user_id,
              status: 'ACTIVE',
              notes: comment,
            },
            select: { id: true },
          });
          await tx.claimEvent.create({
            data: {
              tenant_id: auth.tenant_id,
              group_id: id,
              event_code: 'CLAIM_RECEIPT_RECORDED',
              actor_user_id: auth.user_id,
              source: 'API',
              payload: { receipt_id: Number(receipt.id), receipt_no: receiptNo, amount: input.paid_amount },
              correlation_id: correlationId,
            },
          });
        }

        return { id: Number(id), status: plan.target, row_version: group.row_version + 1 };
      });
    },

    async replaceSectionB(auth, id, input, correlationId) {
      return prisma.$transaction(async (tx) => {
        const group = await visibleGroup(tx, auth, id);
        if (!EDITABLE_STATUSES.includes(group.status)) {
          throw AppError.businessRule('Sections can only change while the group is a draft.');
        }
        const override = hasClaimOverride(auth);
        if (group.adjuster_id !== auth.user_id && !override) {
          throw AppError.forbidden('Only the adjuster who owns the group can change its sections.');
        }
        if (!auth.permissions.includes('claim.submit') && !override) {
          throw AppError.forbidden('Missing permission: claim.submit');
        }

        await tx.monthlyClaimLine.deleteMany({ where: { group_id: id, section: 'B', moved_to_group_id: null } });
        if (input.rows.length > 0) {
          await tx.monthlyClaimLine.createMany({
            data: input.rows.map((row) => ({
              group_id: id,
              casefile_id: null,
              section: 'B',
              source: 'MANUAL',
              line_type: row.line_type ?? null,
              label: row.label,
              rate: null,
              days: null,
              amount: row.amount,
              invoice_no: row.invoice_no ?? null,
              invoice_amount: row.invoice_amount ?? null,
              adj_fees: row.adj_fees ?? null,
              place_of_loss: row.place_of_loss ?? null,
            })),
          });
        }

        const updated = await tx.monthlyClaimGroup.update({
          where: { id },
          data: { row_version: { increment: 1 } },
          select: { row_version: true },
        });
        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: id,
            event_code: 'CLAIM_SECTION_B_UPDATED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: { rows: input.rows.length },
            correlation_id: correlationId,
          },
        });
        return { id: Number(id), row_version: updated.row_version };
      });
    },

    async replaceSectionC(auth, id, input, correlationId) {
      return prisma.$transaction(async (tx) => {
        const group = await visibleGroup(tx, auth, id);
        if (!EDITABLE_STATUSES.includes(group.status)) {
          throw AppError.businessRule('Sections can only change while the group is a draft.');
        }
        const override = hasClaimOverride(auth);
        if (group.adjuster_id !== auth.user_id && !override) {
          throw AppError.forbidden('Only the adjuster who owns the group can change its sections.');
        }
        if (!auth.permissions.includes('claim.submit') && !override) {
          throw AppError.forbidden('Missing permission: claim.submit');
        }

        await tx.monthlyClaimLine.deleteMany({ where: { group_id: id, section: 'C' } });
        if (input.rows.length > 0) {
          await tx.monthlyClaimLine.createMany({
            data: input.rows.map((row) => ({
              group_id: id,
              casefile_id: null,
              section: 'C',
              source: 'DYNAMIC',
              line_type: row.line_type ?? null,
              label: row.label ?? null,
              rate: row.rate ?? null,
              days: row.days ?? null,
              amount: row.amount,
              invoice_no: null,
              invoice_amount: null,
              adj_fees: null,
              place_of_loss: null,
            })),
          });
        }

        const updated = await tx.monthlyClaimGroup.update({
          where: { id },
          data: { row_version: { increment: 1 } },
          select: { row_version: true },
        });
        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: id,
            event_code: 'CLAIM_SECTION_C_UPDATED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: { rows: input.rows.length },
            correlation_id: correlationId,
          },
        });
        return { id: Number(id), row_version: updated.row_version };
      });
    },

    async addNote(auth, id, input, correlationId) {
      const group = await visibleGroup(prisma, auth, id);
      return prisma.$transaction(async (tx) => {
        const note = await tx.monthlyClaimNote.create({
          data: { group_id: id, user_id: auth.user_id, body: input.body },
          select: { id: true, user_id: true, body: true, created_at: true },
        });
        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: group.id,
            event_code: 'CLAIM_NOTE_ADDED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: { note_id: Number(note.id) },
            correlation_id: correlationId,
          },
        });
        const author = await tx.user.findUnique({
          where: { id: auth.user_id },
          select: { username: true, full_name: true },
        });
        return {
          id: Number(note.id),
          user_id: Number(note.user_id),
          user_name: author ? displayName(author) : `User ${String(note.user_id)}`,
          body: note.body,
          created_at: note.created_at.toISOString(),
        };
      });
    },

    async addMessage(auth, id, input, correlationId) {
      return prisma.$transaction(async (tx) => {
        const group = await visibleGroup(tx, auth, id);
        const toUserId = input.to_user_id === undefined ? group.adjuster_id : BigInt(input.to_user_id);
        if (input.to_user_id === undefined && group.adjuster_id === auth.user_id) {
          throw AppError.businessRule('Choose who should receive the message.');
        }

        const recipient = await tx.user.findFirst({
          where: {
            id: toUserId,
            tenant_id: auth.tenant_id,
            is_active: true,
            deleted_at: null,
            OR: [
              { id: group.adjuster_id },
              {
                user_roles: {
                  some: {
                    role: {
                      role_permissions: {
                        some: { permission: { code: { in: [...CLAIM_REVIEWER_PERMISSIONS] } } },
                      },
                    },
                  },
                },
              },
            ],
          },
          select: { id: true, username: true, full_name: true },
        });
        if (!recipient) throw AppError.notFound('Message recipient not found');

        let section: 'B' | 'C' | null = input.section ?? null;
        const lineId = input.line_id === undefined ? null : BigInt(input.line_id);
        let lineLabel: string | null = null;
        if (lineId !== null) {
          const line = await tx.monthlyClaimLine.findFirst({
            where: { id: lineId, group_id: id },
            select: { id: true, section: true, label: true },
          });
          if (!line) throw AppError.notFound('Claim line not found');
          if (line.section !== 'B' && line.section !== 'C') {
            throw AppError.businessRule('Correction messages can target Section B or C only.');
          }
          section = line.section;
          lineLabel = line.label ?? `Line ${String(line.id)}`;
        }

        const messageId = await createClaimMessage(tx, {
          tenantId: auth.tenant_id,
          groupId: id,
          groupMonth: group.month,
          fromUserId: auth.user_id,
          toUserId,
          section,
          lineId,
          body: input.body,
        });
        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: id,
            event_code: 'CLAIM_MESSAGE_SENT',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: {
              to_user_id: Number(toUserId),
              section,
              line_id: lineId === null ? null : Number(lineId),
            },
            correlation_id: correlationId,
          },
        });

        const author = await tx.user.findUnique({
          where: { id: auth.user_id },
          select: { username: true, full_name: true },
        });
        return {
          id: Number(messageId),
          from_user_id: Number(auth.user_id),
          from_user_name: author ? displayName(author) : `User ${String(auth.user_id)}`,
          to_user_id: Number(toUserId),
          to_user_name: displayName(recipient),
          section,
          line_id: lineId === null ? null : Number(lineId),
          line_label: lineLabel,
          body: input.body,
          created_at: new Date().toISOString(),
          read_at: null,
        };
      });
    },

    async setHold(auth, id, input, correlationId) {
      if (!canManageHold(auth)) throw AppError.forbidden('Missing permission to hold a claim.');
      const until = new Date(input.until);
      if (!Number.isFinite(until.getTime())) throw AppError.businessRule('The hold end must be a valid date.');
      if (until <= new Date()) throw AppError.businessRule('The hold end must be in the future.');
      if (until.getTime() - Date.now() > MAX_HOLD_DAYS * 86_400_000) {
        throw AppError.businessRule(`A hold cannot exceed ${MAX_HOLD_DAYS} days.`);
      }

      return prisma.$transaction(async (tx) => {
        const group = await visibleGroup(tx, auth, id);
        if (!HOLDABLE_STATUSES.has(group.status)) {
          throw AppError.businessRule('A hold can only be placed while a claim is under review.');
        }
        const updated = await tx.monthlyClaimGroup.update({
          where: { id },
          data: { hold_until: until, row_version: { increment: 1 } },
          select: { row_version: true },
        });
        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: id,
            event_code: 'CLAIM_HOLD_SET',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: { until: until.toISOString(), reason: input.reason },
            correlation_id: correlationId,
          },
        });
        return { id: Number(id), row_version: updated.row_version };
      });
    },

    async releaseHold(auth, id, input, correlationId) {
      if (!canManageHold(auth)) throw AppError.forbidden('Missing permission to release a claim hold.');

      return prisma.$transaction(async (tx) => {
        const group = await visibleGroup(tx, auth, id);
        if (group.hold_until === null) throw AppError.businessRule('This claim is not on hold.');
        const updated = await tx.monthlyClaimGroup.update({
          where: { id },
          data: { hold_until: null, row_version: { increment: 1 } },
          select: { row_version: true },
        });
        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: id,
            event_code: 'CLAIM_HOLD_RELEASED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: {
              previous_until: group.hold_until.toISOString(),
              reason: input.reason?.trim() || null,
            },
            correlation_id: correlationId,
          },
        });
        return { id: Number(id), row_version: updated.row_version };
      });
    },

    async transferLines(auth, id, input, correlationId) {
      // The day-1 activation may not have run yet; catch up so the target DRAFT exists on the first action of the month.
      await runClaimCalendarForTenant(prisma, auth.tenant_id);
      return prisma.$transaction(async (tx) => {
        const source = await visibleGroup(tx, auth, id);
        if (source.status !== 'PENDING') {
          throw AppError.businessRule('Only a PENDING claim can move lines into the active claim.');
        }
        if (source.adjuster_id !== auth.user_id && !hasClaimOverride(auth)) {
          throw AppError.forbidden('Only the adjuster who owns the PENDING claim can move its lines.');
        }
        if (source.row_version !== input.expected_version) throw AppError.staleVersion();

        const now = new Date();
        const processingMonth = currentInvoiceMonth();
        const target =
          input.target_group_id === undefined
            ? await tx.monthlyClaimGroup.findFirst({
                where: {
                  tenant_id: auth.tenant_id,
                  adjuster_id: source.adjuster_id,
                  status: 'DRAFT',
                  processing_month: processingMonth,
                },
                orderBy: { month: 'desc' },
                select: { id: true, status: true, stage_due_at: true, correction_open: true },
              })
            : await tx.monthlyClaimGroup.findFirst({
                where: {
                  id: BigInt(input.target_group_id),
                  tenant_id: auth.tenant_id,
                  adjuster_id: source.adjuster_id,
                },
                select: { id: true, status: true, stage_due_at: true, correction_open: true },
              });
        if (!target) {
          throw AppError.businessRule('There is no active draft claim to move lines into.');
        }
        if (target.id === source.id) throw AppError.businessRule('A claim cannot move lines into itself.');
        if (target.status !== 'DRAFT') {
          throw AppError.businessRule('Lines can only move into the active draft claim.');
        }
        const editable =
          target.correction_open || target.stage_due_at === null || target.stage_due_at.getTime() > now.getTime();
        if (!editable) {
          throw AppError.businessRule('The active claim is locked; lines can only move during the adjuster window.');
        }

        const lineIds = [...new Set(input.line_ids.map((lineId) => BigInt(lineId)))];
        const lines = await tx.monthlyClaimLine.findMany({
          where: { group_id: source.id, id: { in: lineIds } },
          select: {
            id: true,
            casefile_id: true,
            section: true,
            source: true,
            line_type: true,
            label: true,
            rate: true,
            days: true,
            amount: true,
            invoice_no: true,
            invoice_amount: true,
            adj_fees: true,
            place_of_loss: true,
            claim_type: true,
            file_no: true,
            vehicle_no: true,
            insurer_name: true,
            trav_mileage: true,
            additional: true,
            sd_stamps: true,
            medical_report: true,
            police_doc: true,
            jpj_doc: true,
            misc: true,
            typing: true,
            original_group_id: true,
            original_line_id: true,
            moved_to_group_id: true,
          },
        });
        const movable = lines.filter(
          (line) => (line.section === 'A' || line.section === 'B') && line.moved_to_group_id === null,
        );
        if (movable.length !== lineIds.length) {
          throw AppError.businessRule('Select only Section A or B lines still held by this PENDING claim.');
        }

        await tx.monthlyClaimLine.createMany({
          data: movable.map((line) => ({
            group_id: target.id,
            casefile_id: line.casefile_id,
            section: line.section,
            source: line.source,
            line_type: line.line_type,
            label: line.label,
            rate: line.rate,
            days: line.days,
            amount: line.amount,
            invoice_no: line.invoice_no,
            invoice_amount: line.invoice_amount,
            adj_fees: line.adj_fees,
            place_of_loss: line.place_of_loss,
            claim_type: line.claim_type,
            file_no: line.file_no,
            vehicle_no: line.vehicle_no,
            insurer_name: line.insurer_name,
            trav_mileage: line.trav_mileage,
            additional: line.additional,
            sd_stamps: line.sd_stamps,
            medical_report: line.medical_report,
            police_doc: line.police_doc,
            jpj_doc: line.jpj_doc,
            misc: line.misc,
            typing: line.typing,
            original_group_id: line.original_group_id ?? source.id,
            original_line_id: line.original_line_id ?? line.id,
            moved_from_group_id: source.id,
            moved_to_group_id: null,
            edit_reason: 'Moved from a PENDING claim',
            edited_by: auth.user_id,
            edited_at: now,
          })),
        });
        await tx.monthlyClaimLine.updateMany({
          where: { id: { in: movable.map((line) => line.id) } },
          data: { moved_to_group_id: target.id, edited_by: auth.user_id, edited_at: now },
        });

        const remaining = await tx.monthlyClaimLine.count({
          where: { group_id: source.id, section: { in: ['A', 'B'] }, moved_to_group_id: null },
        });
        const sourceStatus: ClaimGroupStatus = remaining === 0 ? 'TRANSFERRED' : 'PENDING';
        const sourceUpdate = await tx.monthlyClaimGroup.update({
          where: { id: source.id },
          data: { status: sourceStatus, row_version: { increment: 1 } },
          select: { row_version: true },
        });
        const targetUpdate = await tx.monthlyClaimGroup.update({
          where: { id: target.id },
          data: { row_version: { increment: 1 } },
          select: { row_version: true },
        });

        await tx.claimEvent.createMany({
          data: [
            {
              tenant_id: auth.tenant_id,
              group_id: source.id,
              event_code: 'CLAIM_LINES_MOVED',
              actor_user_id: auth.user_id,
              source: 'API',
              payload: {
                target_group_id: Number(target.id),
                line_ids: movable.map((line) => Number(line.id)),
                count: movable.length,
                remaining,
              },
              correlation_id: correlationId,
            },
            {
              tenant_id: auth.tenant_id,
              group_id: target.id,
              event_code: 'CLAIM_LINES_RECEIVED',
              actor_user_id: auth.user_id,
              source: 'API',
              payload: {
                source_group_id: Number(source.id),
                source_month: source.month,
                count: movable.length,
              },
              correlation_id: correlationId,
            },
            ...(sourceStatus === 'TRANSFERRED'
              ? [
                  {
                    tenant_id: auth.tenant_id,
                    group_id: source.id,
                    event_code: 'CLAIM_TRANSFERRED',
                    actor_user_id: auth.user_id,
                    source: 'API' as const,
                    payload: { target_group_id: Number(target.id) },
                    correlation_id: correlationId,
                  },
                ]
              : []),
          ],
        });

        return {
          source_group_id: Number(source.id),
          target_group_id: Number(target.id),
          moved: movable.length,
          source_status: sourceStatus,
          source_row_version: sourceUpdate.row_version,
          target_row_version: targetUpdate.row_version,
        };
      });
    },

    async addAttachment(auth, id, input, correlationId) {
      return prisma.$transaction(async (tx) => {
        const group = await visibleGroup(tx, auth, id);
        if (input.kind === 'PAYMENT_PROOF') {
          if (!canManageProof(auth)) {
            throw AppError.forbidden('Only management or payroll can add payment proof.');
          }
        } else {
          if (group.adjuster_id !== auth.user_id && !hasClaimOverride(auth)) {
            throw AppError.forbidden('Only the owning adjuster can add claim documents.');
          }
          if (!EDITABLE_STATUSES.includes(group.status) && !hasClaimOverride(auth)) {
            throw AppError.businessRule('Claim documents can only be added while the claim is a draft.');
          }
        }

        const lineId = input.line_id === null ? null : BigInt(input.line_id);
        if (lineId !== null) {
          const line = await tx.monthlyClaimLine.findFirst({
            where: { id: lineId, group_id: id },
            select: { id: true },
          });
          if (!line) throw AppError.notFound('Claim line not found');
        }

        const attachment = await tx.monthlyClaimAttachment.create({
          data: {
            group_id: id,
            line_id: lineId,
            storage_key: input.storage_key,
            original_name: input.original_name,
            mime_type: input.mime_type,
            size_bytes: BigInt(input.size_bytes),
            sha256: input.sha256,
            kind: input.kind,
            category: input.category,
            uploaded_by: auth.user_id,
          },
          select: { id: true, uploaded_at: true },
        });
        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: id,
            event_code: 'CLAIM_ATTACHMENT_UPLOADED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: {
              attachment_id: Number(attachment.id),
              kind: input.kind,
              category: input.category,
              line_id: input.line_id,
              name: input.original_name,
            },
            correlation_id: correlationId,
          },
        });

        const uploader = await tx.user.findUnique({
          where: { id: auth.user_id },
          select: { username: true, full_name: true },
        });
        return {
          id: Number(attachment.id),
          line_id: input.line_id,
          kind: input.kind,
          category: input.category,
          original_name: input.original_name,
          mime_type: input.mime_type,
          size_bytes: input.size_bytes,
          uploaded_by: Number(auth.user_id),
          uploaded_by_name: uploader ? displayName(uploader) : null,
          uploaded_at: attachment.uploaded_at.toISOString(),
        };
      });
    },

    async deleteAttachment(auth, id, attachmentId, correlationId) {
      return prisma.$transaction(async (tx) => {
        const group = await visibleGroup(tx, auth, id);
        const attachment = await tx.monthlyClaimAttachment.findFirst({
          where: { id: attachmentId, group_id: id, deleted_at: null },
          select: { id: true, kind: true, original_name: true },
        });
        if (!attachment) throw AppError.notFound('Claim attachment not found');

        if (attachment.kind === 'PAYMENT_PROOF') {
          if (!canManageProof(auth)) {
            throw AppError.forbidden('Only management or payroll can remove payment proof.');
          }
        } else {
          if (group.adjuster_id !== auth.user_id && !hasClaimOverride(auth)) {
            throw AppError.forbidden('Only the owning adjuster can remove claim documents.');
          }
          if (!EDITABLE_STATUSES.includes(group.status) && !hasClaimOverride(auth)) {
            throw AppError.businessRule('Claim documents can only be removed while the claim is a draft.');
          }
        }

        const now = new Date();
        await tx.monthlyClaimAttachment.update({ where: { id: attachment.id }, data: { deleted_at: now } });
        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: id,
            event_code: 'CLAIM_ATTACHMENT_DELETED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: {
              attachment_id: Number(attachment.id),
              kind: attachment.kind,
              name: attachment.original_name,
            },
            correlation_id: correlationId,
          },
        });
      });
    },

    async recordReceipt(auth, id, input, correlationId) {
      if (!auth.permissions.includes('claim.pay')) throw AppError.forbidden('Missing permission: claim.pay');
      const group = await visibleGroup(prisma, auth, id);

      const duplicate = await prisma.paymentReceipt.findUnique({
        where: { receipt_no: input.receipt_no },
        select: { id: true },
      });
      if (duplicate) throw AppError.businessRule(`Receipt ${input.receipt_no} already exists.`);

      return prisma.$transaction(async (tx) => {
        const receipt = await tx.paymentReceipt.create({
          data: {
            group_id: id,
            receipt_no: input.receipt_no,
            amount: input.amount,
            paid_at: new Date(input.paid_at),
            paid_by: auth.user_id,
            status: 'ACTIVE',
            notes: input.notes ?? null,
          },
        });
        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: group.id,
            event_code: 'CLAIM_RECEIPT_RECORDED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: { receipt_id: Number(receipt.id), receipt_no: receipt.receipt_no, amount: input.amount },
            correlation_id: correlationId,
          },
        });
        return receiptDto(tx, receipt);
      });
    },

    async cancelReceipt(auth, id, receiptId, input, correlationId) {
      if (!auth.permissions.includes('claim.pay')) throw AppError.forbidden('Missing permission: claim.pay');
      const group = await visibleGroup(prisma, auth, id);

      return prisma.$transaction(async (tx) => {
        const receipt = await tx.paymentReceipt.findFirst({
          where: { id: receiptId, group_id: id },
          select: {
            id: true,
            receipt_no: true,
            amount: true,
            paid_at: true,
            paid_by: true,
            status: true,
            cancelled_at: true,
            cancel_reason: true,
            notes: true,
            created_at: true,
          },
        });
        if (!receipt) throw AppError.notFound('Receipt not found');
        if (receipt.status === 'CANCELLED') throw AppError.businessRule('This receipt is already cancelled.');

        const cancelled = await tx.paymentReceipt.update({
          where: { id: receiptId },
          data: { status: 'CANCELLED', cancelled_at: new Date(), cancel_reason: input.cancel_reason },
        });
        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: group.id,
            event_code: 'CLAIM_RECEIPT_CANCELLED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: { receipt_id: Number(receiptId), receipt_no: receipt.receipt_no, reason: input.cancel_reason },
            correlation_id: correlationId,
          },
        });
        return receiptDto(tx, cancelled);
      });
    },
  };
}

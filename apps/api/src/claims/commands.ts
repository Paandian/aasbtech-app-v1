import { AppError } from '../http/errors.js';

import { resolveClaimTransition } from './rules.js';
import { claimScopeWhere, hasClaimOverride } from './scope.js';
import { deriveSectionA } from './section-a.js';

import type { AuthContext } from '../auth/context.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type {
  CancelReceiptRequest,
  ClaimCreate,
  ClaimCreateResult,
  ClaimNote,
  ClaimNoteCreate,
  ClaimReceipt,
  ClaimRowVersionResult,
  ClaimSectionBUpdate,
  ClaimSectionCUpdate,
  ClaimTransitionRequest,
  ClaimTransitionResult,
  ClaimGroupStatus,
  RecordReceiptRequest,
} from '@aasb/contracts';

type Tx = Prisma.TransactionClient;

export type ClaimCommandService = {
  create(auth: AuthContext, input: ClaimCreate, correlationId: string): Promise<ClaimCreateResult>;
  transition(
    auth: AuthContext,
    id: bigint,
    input: ClaimTransitionRequest,
    correlationId: string,
  ): Promise<ClaimTransitionResult>;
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
      status: true,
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
      if (!auth.permissions.includes('claim.submit')) {
        throw AppError.forbidden('Missing permission: claim.submit');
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

      return prisma.$transaction(async (tx) => {
        const group = await tx.monthlyClaimGroup.create({
          data: {
            tenant_id: auth.tenant_id,
            adjuster_id: adjusterId,
            month: input.month,
            status: 'DRAFT',
            branch_id: adjuster.user_branches[0]?.branch_id ?? null,
            activated_at: new Date(),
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

    async transition(auth, id, input, correlationId) {
      return prisma.$transaction(async (tx) => {
        const group = await visibleGroup(tx, auth, id);
        if (group.row_version !== input.expected_version) throw AppError.staleVersion();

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

        if (group.status === 'DRAFT' && input.status === 'MANAGER_REVIEW') {
          const derived = await deriveSectionA(tx as unknown as PrismaClient, group);
          await tx.monthlyClaimLine.deleteMany({ where: { group_id: id, section: 'A' } });
          if (derived.rows.length > 0) {
            await tx.monthlyClaimLine.createMany({
              data: derived.rows.map((row) => ({ ...row, group_id: id })),
            });
          }
        }

        const data: Prisma.MonthlyClaimGroupUncheckedUpdateInput = {
          status: input.status,
          row_version: { increment: 1 },
        };
        if (group.status === 'PRE-DRAFT' && input.status === 'DRAFT') data.activated_at = now;
        if (group.status === 'DRAFT' && input.status === 'MANAGER_REVIEW') data.submitted_at = now;
        if (input.status === 'PENDING') {
          data.carried_forward_at = now;
          data.carried_from_month = group.month;
        }
        if (input.status === 'PAID') {
          data.paid_at = now;
          data.paid_amount = input.paid_amount ?? '0.00';
        }

        await tx.monthlyClaimGroup.update({ where: { id }, data });

        await tx.claimEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            group_id: id,
            event_code: 'CLAIM_STATUS_CHANGED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: {
              from: group.status,
              to: input.status,
              comment,
              reason,
              override,
            },
            correlation_id: correlationId,
          },
        });

        if (input.status === 'PAID' && input.paid_amount !== undefined) {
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

        return { id: Number(id), status: input.status, row_version: group.row_version + 1 };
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

        await tx.monthlyClaimLine.deleteMany({ where: { group_id: id, section: 'B' } });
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

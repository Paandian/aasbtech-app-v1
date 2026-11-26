import { buildReference } from '../casefiles/store.js';
import { AppError } from '../http/errors.js';

import { recordAdminAudit } from './audit.js';

import type { AuthContext } from '../auth/context.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type { AdminRequestContext } from './users.js';
import type {
  AdminIntegrationApprove,
  AdminIntegrationBatchPage,
  AdminIntegrationBatchListQuery,
  AdminIntegrationReject,
  AdminIntegrationRow,
  AdminIntegrationRowDetail,
  AdminIntegrationRowListQuery,
  AdminIntegrationRowPage,
  AdminIntegrationRowStatus,
  AdminIntegrationSummary,
} from '@aasb/contracts';
import type { Logger } from 'pino';

/**
 * Merimen batches and the pending-row review queue. Read access is `integration.view`; approve/reject is
 * `integration.approve`. A row is never deleted; rejection keeps the reason and the reviewer. Approval links a matching
 * existing casefile by claim number when exactly one match exists, but does not create a casefile (the create slice is
 * separate).
 */
export type AdminIntegrationsService = {
  batches(auth: AuthContext, query: AdminIntegrationBatchListQuery): Promise<AdminIntegrationBatchPage>;
  rows(auth: AuthContext, query: AdminIntegrationRowListQuery): Promise<AdminIntegrationRowPage>;
  detail(auth: AuthContext, id: bigint): Promise<AdminIntegrationRowDetail>;
  approve(
    auth: AuthContext,
    id: bigint,
    input: AdminIntegrationApprove,
    context: AdminRequestContext,
  ): Promise<AdminIntegrationRowDetail>;
  reject(
    auth: AuthContext,
    id: bigint,
    input: AdminIntegrationReject,
    context: AdminRequestContext,
  ): Promise<AdminIntegrationRowDetail>;
};

const ROW_SELECT = {
  id: true,
  batch_id: true,
  external_case_id: true,
  claim_no: true,
  status: true,
  error: true,
  review_comment: true,
  reviewed_by: true,
  processed_at: true,
  casefile_id: true,
  batch: { select: { file_name: true, source: true, received_at: true } },
  casefile: {
    select: {
      id: true,
      created_at: true,
      department: { select: { name: true } },
      file_classification: { select: { code: true } },
      branch: { select: { code: true } },
    },
  },
} satisfies Prisma.IntegrationRowSelect;

type Row = Prisma.IntegrationRowGetPayload<{ select: typeof ROW_SELECT }>;

const SENSITIVE_KEY = /(nric|id_no|password|secret|token|credential)/i;

/** Merimen payloads carry the insured NRIC in `insured_id_no`; redact it before the detail dialog sees the payload. */
export function redactIntegrationPayload(value: unknown, key = ''): unknown {
  if (SENSITIVE_KEY.test(key)) return '[redacted]';
  if (Array.isArray(value)) return value.map((entry) => redactIntegrationPayload(entry));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([entryKey, entry]) => [
        entryKey,
        redactIntegrationPayload(entry, entryKey),
      ]),
    );
  }
  return value;
}

function statusOf(value: string): AdminIntegrationRowStatus {
  return value as AdminIntegrationRowStatus;
}

export function createAdminIntegrationsService(prisma: PrismaClient, logger: Logger): AdminIntegrationsService {
  async function reviewerNames(ids: bigint[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const users = await prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, username: true, full_name: true },
    });
    return new Map(users.map((user) => [String(user.id), user.username.trim() || user.full_name || 'Former user']));
  }

  function toRow(row: Row, names: Map<string, string>): AdminIntegrationRow {
    return {
      id: Number(row.id),
      batch_id: Number(row.batch_id),
      batch_file_name: row.batch.file_name,
      batch_source: row.batch.source,
      external_case_id: row.external_case_id,
      claim_no: row.claim_no,
      status: statusOf(row.status),
      error: row.error,
      review_comment: row.review_comment,
      reviewed_by: row.reviewed_by === null ? null : Number(row.reviewed_by),
      reviewer_name: row.reviewed_by === null ? null : (names.get(String(row.reviewed_by)) ?? null),
      processed_at: row.processed_at?.toISOString() ?? null,
      casefile_id: row.casefile_id === null ? null : Number(row.casefile_id),
      casefile_reference:
        row.casefile === null
          ? null
          : buildReference({
              id: row.casefile.id,
              created_at: row.casefile.created_at,
              departmentName: row.casefile.department?.name ?? null,
              classificationCode: row.casefile.file_classification?.code ?? null,
              branchCode: row.casefile.branch?.code ?? null,
            }),
      batch_received_at: row.batch.received_at.toISOString(),
    };
  }

  async function summary(tenantId: bigint, batchId?: number): Promise<AdminIntegrationSummary> {
    const counts = await prisma.integrationRow.groupBy({
      by: ['status'],
      where: {
        batch: { tenant_id: tenantId },
        ...(batchId === undefined ? {} : { batch_id: BigInt(batchId) }),
      },
      _count: { _all: true },
    });
    const byStatus = new Map(counts.map((row) => [row.status, row._count._all]));
    return {
      pending: byStatus.get('PENDING') ?? 0,
      approved: byStatus.get('APPROVED') ?? 0,
      rejected: byStatus.get('REJECTED') ?? 0,
      error: byStatus.get('ERROR') ?? 0,
    };
  }

  async function requireRow(tenantId: bigint, id: bigint): Promise<Row & { payload: Prisma.JsonValue }> {
    const row = await prisma.integrationRow.findFirst({
      where: { id, batch: { tenant_id: tenantId } },
      select: { ...ROW_SELECT, payload: true },
    });
    if (!row) throw AppError.notFound('Integration row not found');
    return row;
  }

  async function detailFor(tenantId: bigint, id: bigint): Promise<AdminIntegrationRowDetail> {
    const row = await requireRow(tenantId, id);
    const names = row.reviewed_by === null ? new Map() : await reviewerNames([row.reviewed_by]);
    return { ...toRow(row, names), payload: redactIntegrationPayload(row.payload) };
  }

  async function decide(
    auth: AuthContext,
    id: bigint,
    status: 'APPROVED' | 'REJECTED',
    comment: string | null,
    context: AdminRequestContext,
  ): Promise<AdminIntegrationRowDetail> {
    const row = await requireRow(auth.tenant_id, id);
    if (row.status !== 'PENDING') {
      throw AppError.businessRule('Only a pending row can be approved or rejected');
    }

    let casefileId = row.casefile_id;
    if (status === 'APPROVED' && casefileId === null) {
      // V3 claim numbers occasionally carry leading/trailing whitespace (tabs are common). Match on the trimmed value so
      // a clean Merimen claim can still find its casefile; two matches stay unlinked because the link would be ambiguous.
      const matches = await prisma.$queryRaw<Array<{ id: bigint }>>`
        SELECT id
        FROM casefile
        WHERE tenant_id = ${auth.tenant_id}
          AND deleted_at IS NULL
          AND claim_no IS NOT NULL
          AND REGEXP_REPLACE(claim_no, '^[[:space:]]+|[[:space:]]+$', '') = ${row.claim_no.trim()}
        LIMIT 2
      `;
      if (matches.length === 1) casefileId = matches[0]?.id ?? null;
    }
    if (status === 'REJECTED') casefileId = null;

    const at = new Date();
    await prisma.integrationRow.update({
      where: { id },
      data: {
        status,
        processed_at: at,
        review_comment: comment,
        reviewed_by: auth.user_id,
        casefile_id: casefileId,
      },
    });

    await recordAdminAudit(prisma, logger, {
      tenant_id: auth.tenant_id,
      actor_user_id: auth.user_id,
      action: status === 'APPROVED' ? 'INTEGRATION_ROW_APPROVED' : 'INTEGRATION_ROW_REJECTED',
      entity_type: 'integration-row',
      entity_id: id,
      ip: context.ip,
      user_agent: context.user_agent,
      before: { status: row.status, casefile_id: row.casefile_id === null ? null : Number(row.casefile_id) },
      after: {
        status,
        comment,
        casefile_id: casefileId === null ? null : Number(casefileId),
      },
    });

    return detailFor(auth.tenant_id, id);
  }

  return {
    async batches(auth, query) {
      const where: Prisma.IntegrationBatchWhereInput = { tenant_id: auth.tenant_id };
      const [total, rows] = await prisma.$transaction([
        prisma.integrationBatch.count({ where }),
        prisma.integrationBatch.findMany({
          where,
          orderBy: { received_at: 'desc' },
          skip: (query.page - 1) * query.page_size,
          take: query.page_size,
          select: {
            id: true,
            source: true,
            file_name: true,
            received_at: true,
            row_count: true,
            status: true,
            error: true,
          },
        }),
      ]);

      return {
        data: rows.map((row) => ({
          id: Number(row.id),
          source: row.source,
          file_name: row.file_name,
          received_at: row.received_at.toISOString(),
          row_count: row.row_count,
          status: row.status as 'RECEIVED' | 'PARSED' | 'PARTIAL' | 'FAILED',
          error: row.error,
        })),
        meta: { page: query.page, page_size: query.page_size, total },
      };
    },

    async rows(auth, query) {
      const where: Prisma.IntegrationRowWhereInput = { batch: { tenant_id: auth.tenant_id } };
      if (query.batch_id !== undefined) where.batch_id = BigInt(query.batch_id);
      if (query.status) where.status = query.status;
      if (query.q) {
        where.OR = [{ external_case_id: { contains: query.q } }, { claim_no: { contains: query.q } }];
      }

      const [total, rows, counts] = await Promise.all([
        prisma.integrationRow.count({ where }),
        prisma.integrationRow.findMany({
          where,
          orderBy: { id: 'desc' },
          skip: (query.page - 1) * query.page_size,
          take: query.page_size,
          select: ROW_SELECT,
        }),
        summary(auth.tenant_id, query.batch_id),
      ]);

      const names = await reviewerNames([
        ...new Set(rows.flatMap((row) => (row.reviewed_by === null ? [] : [row.reviewed_by]))),
      ]);

      return {
        data: rows.map((row) => toRow(row, names)),
        meta: { page: query.page, page_size: query.page_size, total },
        summary: counts,
      };
    },

    async detail(auth, id) {
      return detailFor(auth.tenant_id, id);
    },

    async approve(auth, id, input, context) {
      return decide(auth, id, 'APPROVED', input.comment?.trim() || null, context);
    },

    async reject(auth, id, input, context) {
      return decide(auth, id, 'REJECTED', input.comment.trim(), context);
    },
  };
}

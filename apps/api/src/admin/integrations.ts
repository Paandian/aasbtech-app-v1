import { randomUUID } from 'node:crypto';

import { buildReference } from '../casefiles/store.js';
import { AppError } from '../http/errors.js';
import {
  loadMerimenRetention,
  merimenHousekeepingStatus,
  MERIMEN_HOUSEKEEPING_JOB,
  runMerimenHousekeeping,
} from '../integrations/merimen-housekeeping.js';

import { recordAdminAudit } from './audit.js';

import type { AuthContext } from '../auth/context.js';
import type { CasefileCreateService } from '../casefiles/create.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type { MerimenSource } from '../integrations/merimen-source.js';
import type { DocumentStorage } from '../storage/storage.js';
import type { AdminRequestContext } from './users.js';
import type {
  AdminIntegrationApprove,
  AdminIntegrationBatchPage,
  AdminIntegrationBatchListQuery,
  AdminIntegrationBulkDelete,
  AdminIntegrationBulkReject,
  AdminIntegrationBulkResult,
  AdminIntegrationHousekeeping,
  AdminIntegrationHousekeepingRun,
  AdminIntegrationHousekeepingRunResult,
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
 * `integration.approve`. Approval links an existing casefile when exactly one claim-number match exists and otherwise
 * creates one through the same service the Add Case dialog uses. Bulk reject/delete exists for re-sent files and old
 * redundant rows; an approved row is never deleted by the review queue.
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
  bulkReject(
    auth: AuthContext,
    input: AdminIntegrationBulkReject,
    context: AdminRequestContext,
  ): Promise<AdminIntegrationBulkResult>;
  bulkDelete(
    auth: AuthContext,
    input: AdminIntegrationBulkDelete,
    context: AdminRequestContext,
  ): Promise<AdminIntegrationBulkResult>;
  housekeeping(auth: AuthContext): Promise<AdminIntegrationHousekeeping>;
  runHousekeeping(
    auth: AuthContext,
    input: AdminIntegrationHousekeepingRun,
    context: AdminRequestContext,
  ): Promise<AdminIntegrationHousekeepingRunResult>;
};

export type AdminIntegrationsDeps = {
  storage: DocumentStorage;
  /** A fresh source per run; the admin service closes it after housekeeping. */
  openSource: () => MerimenSource;
};

const ROW_SELECT = {
  id: true,
  batch_id: true,
  external_case_id: true,
  claim_no: true,
  claim_action: true,
  status: true,
  error: true,
  review_comment: true,
  reviewed_by: true,
  processed_at: true,
  casefile_id: true,
  matched_casefile_id: true,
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

function payloadText(payload: Record<string, unknown>, key: string): string {
  const value = payload[key];
  return typeof value === 'string' ? value.trim() : '';
}

/** Malaysia business date; the V3 create used the assignment date as the firm's receipt date. */
function malaysiaToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function createAdminIntegrationsService(
  prisma: PrismaClient,
  logger: Logger,
  casefileCreate: CasefileCreateService,
  deps: AdminIntegrationsDeps,
): AdminIntegrationsService {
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
      claim_action: row.claim_action,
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
      matched_casefile_id: row.matched_casefile_id === null ? null : Number(row.matched_casefile_id),
      duplicate: row.matched_casefile_id !== null,
      batch_received_at: row.batch.received_at.toISOString(),
    };
  }

  async function summary(tenantId: bigint, batchId?: number): Promise<AdminIntegrationSummary> {
    const base = {
      batch: { tenant_id: tenantId },
      ...(batchId === undefined ? {} : { batch_id: BigInt(batchId) }),
    } satisfies Prisma.IntegrationRowWhereInput;
    const [counts, duplicate] = await Promise.all([
      prisma.integrationRow.groupBy({
        by: ['status'],
        where: base,
        _count: { _all: true },
      }),
      prisma.integrationRow.count({
        where: { ...base, status: 'PENDING', matched_casefile_id: { not: null } },
      }),
    ]);
    const byStatus = new Map(counts.map((row) => [row.status, row._count._all]));
    return {
      pending: byStatus.get('PENDING') ?? 0,
      approved: byStatus.get('APPROVED') ?? 0,
      rejected: byStatus.get('REJECTED') ?? 0,
      error: byStatus.get('ERROR') ?? 0,
      duplicate,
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

  /** Exact, case-insensitive claim-number link. Two matches stay unlinked because the choice would be arbitrary. */
  async function matchedCasefileId(auth: AuthContext, row: Row): Promise<bigint | null> {
    if (row.matched_casefile_id !== null) {
      const existing = await prisma.casefile.findFirst({
        where: { id: row.matched_casefile_id, tenant_id: auth.tenant_id, deleted_at: null },
        select: { id: true },
      });
      if (existing) return existing.id;
    }
    const matches = await prisma.$queryRaw<Array<{ id: bigint }>>`
      SELECT id
      FROM casefile
      WHERE tenant_id = ${auth.tenant_id}
        AND deleted_at IS NULL
        AND claim_no IS NOT NULL
        AND REGEXP_REPLACE(claim_no, '^[[:space:]]+|[[:space:]]+$', '') = ${row.claim_no.trim()}
      LIMIT 2
    `;
    return matches.length === 1 ? (matches[0]?.id ?? null) : null;
  }

  async function insurerFromPayload(tenantId: bigint, payload: Record<string, unknown>): Promise<bigint | null> {
    const names = [payloadText(payload, 'handling_insurer'), payloadText(payload, 'claimant_insurer')].filter(
      (name) => name.length > 0,
    );
    if (names.length === 0) return null;
    const insurers = await prisma.insurer.findMany({
      where: { tenant_id: tenantId, deleted_at: null, is_active: true },
      select: { id: true, name: true },
    });
    const matches = new Set<bigint>();
    for (const name of names) {
      const lower = name.toLowerCase();
      for (const insurer of insurers) if (insurer.name.trim().toLowerCase() === lower) matches.add(insurer.id);
    }
    return matches.size === 1 ? ([...matches][0] ?? null) : null;
  }

  /** Creates the casefile through the Add Case service, so permissions, field validation and the event stay in one place. */
  async function createCasefileForRow(
    auth: AuthContext,
    row: Row & { payload: Prisma.JsonValue },
    input: AdminIntegrationApprove,
  ): Promise<bigint> {
    if (input.department_id === undefined) {
      throw AppError.businessRule('Choose a department before creating the casefile');
    }
    const payload =
      row.payload !== null && typeof row.payload === 'object' && !Array.isArray(row.payload)
        ? (row.payload as Record<string, unknown>)
        : {};

    let insurerId = input.insurer_id ?? null;
    if (insurerId === null) {
      const matched = await insurerFromPayload(auth.tenant_id, payload);
      insurerId = matched === null ? null : Number(matched);
    }
    if (insurerId === null) {
      throw AppError.businessRule('Choose an insurer: the Merimen insurer name did not match exactly one record');
    }

    const dateOfLoss = payloadText(payload, 'date_of_loss');
    if (!dateOfLoss) throw AppError.businessRule('The Merimen row has no usable Date of Loss; reject the row');

    const assignmentDate =
      input.assignment_date || payloadText(payload, 'assignment_date') || malaysiaToday(new Date());
    const vehicleNo = payloadText(payload, 'insured_veh_reg_no');
    const insuredName = payloadText(payload, 'insured_name');
    const placeOfLoss = input.place_of_loss ?? payloadText(payload, 'place_of_loss');
    const claimAction = row.claim_action.trim() || 'case';

    const created = await casefileCreate.create(
      auth,
      {
        department_id: input.department_id,
        insurer_id: insurerId,
        claim_no: row.claim_no,
        date_of_assignment: assignmentDate,
        date_of_loss: dateOfLoss,
        insurer_comment: `Imported from Merimen ${row.external_case_id} (${claimAction}).`,
        ...(input.file_classification_id === undefined ? {} : { file_classification_id: input.file_classification_id }),
        ...(input.branch_id === undefined ? {} : { branch_id: input.branch_id }),
        ...(input.handler_id === undefined ? {} : { handler_id: input.handler_id }),
        ...(input.state_id === undefined ? {} : { state_id: input.state_id }),
        ...(placeOfLoss ? { place_of_loss: placeOfLoss } : {}),
        ...(vehicleNo ? { vehicle_no: vehicleNo } : {}),
        ...(insuredName ? { insured_name: insuredName } : {}),
      },
      randomUUID(),
    );
    return BigInt(created.id);
  }

  async function decide(
    auth: AuthContext,
    id: bigint,
    status: 'APPROVED' | 'REJECTED',
    comment: string | null,
    context: AdminRequestContext,
    input: AdminIntegrationApprove = {},
  ): Promise<AdminIntegrationRowDetail> {
    const row = await requireRow(auth.tenant_id, id);
    if (row.status !== 'PENDING') {
      throw AppError.businessRule('Only a pending row can be approved or rejected');
    }

    let casefileId: bigint | null = null;
    let created = false;
    if (status === 'APPROVED') {
      casefileId = await matchedCasefileId(auth, row);
      if (casefileId === null) {
        casefileId = await createCasefileForRow(auth, row, input);
        created = true;
      }
    }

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
        casefile_created: created,
      },
    });

    return detailFor(auth.tenant_id, id);
  }

  async function openSource<T>(work: (source: MerimenSource) => Promise<T>): Promise<T> {
    const source = deps.openSource();
    try {
      return await work(source);
    } finally {
      await source.close();
    }
  }

  async function housekeepingFor(auth: AuthContext): Promise<AdminIntegrationHousekeeping> {
    return openSource(async (source) =>
      merimenHousekeepingStatus({
        prisma,
        storage: deps.storage,
        source,
        tenantId: auth.tenant_id,
      }),
    );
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
            skipped_count: true,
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
          skipped_count: row.skipped_count,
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
      if (query.duplicates_only) {
        where.status = 'PENDING';
        where.matched_casefile_id = { not: null };
      }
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
      return decide(auth, id, 'APPROVED', input.comment?.trim() || null, context, input);
    },

    async reject(auth, id, input, context) {
      return decide(auth, id, 'REJECTED', input.comment.trim(), context);
    },

    async bulkReject(auth, input, context) {
      const rows = await prisma.integrationRow.findMany({
        where: {
          id: { in: input.ids.map((id) => BigInt(id)) },
          status: 'PENDING',
          batch: { tenant_id: auth.tenant_id },
        },
        select: { id: true, batch_id: true },
      });
      if (rows.length === 0) return { updated: 0, skipped: input.ids.length };

      const at = new Date();
      await prisma.$transaction(
        rows.map((row) =>
          prisma.integrationRow.update({
            where: { id: row.id },
            data: {
              status: 'REJECTED',
              processed_at: at,
              review_comment: input.comment,
              reviewed_by: auth.user_id,
              casefile_id: null,
            },
          }),
        ),
      );

      await recordAdminAudit(prisma, logger, {
        tenant_id: auth.tenant_id,
        actor_user_id: auth.user_id,
        action: 'INTEGRATION_ROW_BULK_REJECTED',
        entity_type: 'integration-row',
        entity_id: null,
        ip: context.ip,
        user_agent: context.user_agent,
        before: { ids: input.ids },
        after: { rejected: rows.map((row) => Number(row.id)), comment: input.comment },
      });

      return { updated: rows.length, skipped: input.ids.length - rows.length };
    },

    async bulkDelete(auth, input, context) {
      // Only undecided rows that already duplicate an existing casefile can be removed from the queue.
      const rows = await prisma.integrationRow.findMany({
        where: {
          id: { in: input.ids.map((id) => BigInt(id)) },
          status: 'PENDING',
          matched_casefile_id: { not: null },
          batch: { tenant_id: auth.tenant_id },
        },
        select: { id: true, external_case_id: true, claim_no: true, batch_id: true },
      });
      if (rows.length === 0) return { updated: 0, skipped: input.ids.length };

      await prisma.integrationRow.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });

      await recordAdminAudit(prisma, logger, {
        tenant_id: auth.tenant_id,
        actor_user_id: auth.user_id,
        action: 'INTEGRATION_ROW_BULK_DELETED',
        entity_type: 'integration-row',
        entity_id: null,
        ip: context.ip,
        user_agent: context.user_agent,
        before: { rows: rows.map((row) => ({ id: Number(row.id), case: row.external_case_id, claim: row.claim_no })) },
        after: { deleted: rows.length },
      });

      return { updated: rows.length, skipped: input.ids.length - rows.length };
    },

    async housekeeping(auth) {
      return housekeepingFor(auth);
    },

    async runHousekeeping(auth, input, context) {
      const retention = await loadMerimenRetention(prisma, auth.tenant_id);
      const run = await prisma.jobRun.create({ data: { job_code: MERIMEN_HOUSEKEEPING_JOB } });
      try {
        const result = await openSource(async (source) =>
          runMerimenHousekeeping({
            prisma,
            storage: deps.storage,
            source,
            tenantId: auth.tenant_id,
            dryRun: input.dry_run,
            retention,
          }),
        );
        await prisma.jobRun.update({
          where: { id: run.id },
          data: { status: 'OK', finished_at: new Date(), stats: result },
        });
        await recordAdminAudit(prisma, logger, {
          tenant_id: auth.tenant_id,
          actor_user_id: auth.user_id,
          action: input.dry_run ? 'INTEGRATION_HOUSEKEEPING_PREVIEWED' : 'INTEGRATION_HOUSEKEEPING_RUN',
          entity_type: 'integration-housekeeping',
          entity_id: null,
          ip: context.ip,
          user_agent: context.user_agent,
          before: {},
          after: { ...result },
        });
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Housekeeping failed';
        await prisma.jobRun.update({
          where: { id: run.id },
          data: { status: 'FAILED', finished_at: new Date(), error: message.slice(0, 4000) },
        });
        throw error;
      }
    },
  };
}

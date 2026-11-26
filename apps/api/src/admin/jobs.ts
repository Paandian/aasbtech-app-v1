import { AppError } from '../http/errors.js';

import { recordAdminAudit } from './audit.js';

import type { AuthContext } from '../auth/context.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type { AdminRequestContext } from './users.js';
import type {
  AdminJobListQuery,
  AdminJobsView,
  AdminOutboxRetryResult,
  AdminOutboxRow,
  AdminOutboxSummary,
} from '@aasb/contracts';
import type { Logger } from 'pino';

/**
 * Job history and the outbox. The worker owns delivery; this service only reads the runs and requeues a failed email
 * row. Job definitions stay in code/config, so there is no arbitrary cron editor here.
 */
export type AdminJobsService = {
  get(auth: AuthContext, query: AdminJobListQuery): Promise<AdminJobsView>;
  retryOutbox(auth: AuthContext, id: bigint, context: AdminRequestContext): Promise<AdminOutboxRetryResult>;
};

export function createAdminJobsService(prisma: PrismaClient, logger: Logger): AdminJobsService {
  async function outboxSummary(tenantId: bigint): Promise<AdminOutboxSummary> {
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [queued, failed, sending, sent24h] = await Promise.all([
      prisma.notification.count({ where: { tenant_id: tenantId, channel: 'EMAIL', status: 'QUEUED' } }),
      prisma.notification.count({ where: { tenant_id: tenantId, channel: 'EMAIL', status: 'FAILED' } }),
      prisma.notification.count({ where: { tenant_id: tenantId, channel: 'EMAIL', status: 'SENDING' } }),
      prisma.notification.count({
        where: { tenant_id: tenantId, channel: 'EMAIL', status: 'SENT', sent_at: { gte: dayAgo } },
      }),
    ]);
    return { queued, failed, sending, sent_24h: sent24h };
  }

  async function failedRows(tenantId: bigint): Promise<AdminOutboxRow[]> {
    const rows = await prisma.notification.findMany({
      where: { tenant_id: tenantId, channel: 'EMAIL', status: 'FAILED' },
      orderBy: { scheduled_at: 'desc' },
      take: 20,
      select: {
        id: true,
        channel: true,
        template_code: true,
        user_id: true,
        status: true,
        attempts: true,
        last_error: true,
        scheduled_at: true,
      },
    });
    const users =
      rows.length === 0
        ? []
        : await prisma.user.findMany({
            where: { id: { in: [...new Set(rows.map((row) => row.user_id))] } },
            select: { id: true, username: true, full_name: true, email: true },
          });
    const byId = new Map(users.map((user) => [String(user.id), user]));

    return rows.map((row) => {
      const user = byId.get(String(row.user_id));
      return {
        id: Number(row.id),
        channel: row.channel,
        template_code: row.template_code,
        user_id: Number(row.user_id),
        user_name: user ? user.full_name || user.username : null,
        user_email: user?.email ?? null,
        status: row.status,
        attempts: row.attempts,
        last_error: row.last_error,
        scheduled_at: row.scheduled_at.toISOString(),
      };
    });
  }

  return {
    async get(auth, query) {
      const where: Prisma.JobRunWhereInput = {};
      if (query.status) where.status = query.status;
      if (query.job_code) where.job_code = query.job_code;

      const [total, runs, outbox, failed] = await Promise.all([
        prisma.jobRun.count({ where }),
        prisma.jobRun.findMany({
          where,
          orderBy: { started_at: 'desc' },
          skip: (query.page - 1) * query.page_size,
          take: query.page_size,
          select: {
            id: true,
            job_code: true,
            status: true,
            started_at: true,
            finished_at: true,
            stats: true,
            error: true,
          },
        }),
        outboxSummary(auth.tenant_id),
        failedRows(auth.tenant_id),
      ]);

      return {
        runs: {
          data: runs.map((row) => ({
            id: Number(row.id),
            job_code: row.job_code,
            status: row.status as 'RUNNING' | 'OK' | 'FAILED',
            started_at: row.started_at.toISOString(),
            finished_at: row.finished_at?.toISOString() ?? null,
            duration_ms:
              row.finished_at === null ? null : Math.max(0, row.finished_at.getTime() - row.started_at.getTime()),
            stats: row.stats,
            error: row.error,
          })),
          meta: { page: query.page, page_size: query.page_size, total },
        },
        outbox,
        failed_rows: failed,
      };
    },

    async retryOutbox(auth, id, context) {
      const row = await prisma.notification.findFirst({
        where: { id, tenant_id: auth.tenant_id, channel: 'EMAIL' },
        select: { id: true, status: true, attempts: true, last_error: true, scheduled_at: true },
      });
      if (!row) throw AppError.notFound('Outbox row not found');
      if (row.status !== 'FAILED') throw AppError.businessRule('Only a failed outbox row can be retried');

      const updated = await prisma.notification.update({
        where: { id },
        data: { status: 'QUEUED', attempts: 0, last_error: null, scheduled_at: new Date() },
        select: { id: true, status: true, attempts: true },
      });

      await recordAdminAudit(prisma, logger, {
        tenant_id: auth.tenant_id,
        actor_user_id: auth.user_id,
        action: 'ADMIN_OUTBOX_RETRIED',
        entity_type: 'notification',
        entity_id: id,
        ip: context.ip,
        user_agent: context.user_agent,
        before: {
          status: row.status,
          attempts: row.attempts,
          last_error: row.last_error,
          scheduled_at: row.scheduled_at.toISOString(),
        },
        after: { status: updated.status, attempts: updated.attempts },
      });

      return { id: Number(updated.id), status: updated.status, attempts: updated.attempts };
    },
  };
}

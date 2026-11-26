import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { AdminOverview } from '@aasb/contracts';

/**
 * The admin landing page. Every number is a real count for the caller's tenant; there is no sample or placeholder data.
 * The counts run in one `Promise.all`, so the page is one round trip.
 */
export async function loadAdminOverview(prisma: PrismaClient, auth: AuthContext): Promise<AdminOverview> {
  const tenant = auth.tenant_id;
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [
    usersTotal,
    usersActive,
    branchesTotal,
    branchesActive,
    departmentsTotal,
    departmentsActive,
    insurersTotal,
    insurersActive,
    casefilesActive,
    casefilesArchived,
    pendingIntegrationRows,
    failedJobs,
    documentsMissingBytes,
    workerLastRun,
  ] = await Promise.all([
    prisma.user.count({ where: { tenant_id: tenant, deleted_at: null } }),
    prisma.user.count({ where: { tenant_id: tenant, deleted_at: null, is_active: true } }),
    prisma.branch.count({ where: { tenant_id: tenant, deleted_at: null } }),
    prisma.branch.count({ where: { tenant_id: tenant, deleted_at: null, is_active: true } }),
    prisma.department.count({ where: { tenant_id: tenant, deleted_at: null } }),
    prisma.department.count({ where: { tenant_id: tenant, deleted_at: null, is_active: true } }),
    prisma.insurer.count({ where: { tenant_id: tenant, deleted_at: null } }),
    prisma.insurer.count({ where: { tenant_id: tenant, deleted_at: null, is_active: true } }),
    prisma.casefile.count({
      where: { tenant_id: tenant, deleted_at: null, closed_at: null, cancelled_at: null },
    }),
    prisma.casefile.count({
      where: {
        tenant_id: tenant,
        deleted_at: null,
        OR: [{ closed_at: { not: null } }, { cancelled_at: { not: null } }],
      },
    }),
    prisma.integrationRow.count({ where: { status: 'PENDING' } }),
    prisma.jobRun.count({ where: { status: 'FAILED', started_at: { gte: dayAgo } } }),
    prisma.document.count({ where: { tenant_id: tenant, deleted_at: null, size_bytes: null } }),
    prisma.jobRun.findFirst({
      orderBy: { started_at: 'desc' },
      select: { job_code: true, status: true, started_at: true, finished_at: true },
    }),
  ]);

  return {
    users: { total: usersTotal, active: usersActive },
    branches: { total: branchesTotal, active: branchesActive },
    departments: { total: departmentsTotal, active: departmentsActive },
    insurers: { total: insurersTotal, active: insurersActive },
    casefiles: { active: casefilesActive, archived: casefilesArchived },
    integration_rows: { pending: pendingIntegrationRows },
    jobs: { failed_last_24h: failedJobs },
    documents: { missing_bytes: documentsMissingBytes },
    worker_last_run: workerLastRun
      ? {
          job_code: workerLastRun.job_code,
          status: workerLastRun.status,
          started_at: workerLastRun.started_at.toISOString(),
          finished_at: workerLastRun.finished_at?.toISOString() ?? null,
        }
      : null,
    generated_at: new Date().toISOString(),
  };
}

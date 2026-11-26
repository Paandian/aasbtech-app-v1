import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { DocumentStorage } from '../storage/storage.js';
import type {
  AdminStorage,
  AdminStorageSection,
  AdminStorageType,
  AdminSystemStatus,
  AdminOutboxSummary,
} from '@aasb/contracts';

/**
 * Storage health and system status. Both are read-only. The storage provider is passed in so the page can state where
 * bytes actually live (local volume or Nginx X-Accel prefix) without guessing.
 */
export type AdminOperationsService = {
  storage(auth: AuthContext): Promise<AdminStorage>;
  status(auth: AuthContext): Promise<AdminSystemStatus>;
};

function number(value: bigint | number | null | undefined): number {
  return value === null || value === undefined ? 0 : Number(value);
}

async function outboxSummary(prisma: PrismaClient, tenantId: bigint): Promise<AdminOutboxSummary> {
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

export function createAdminOperationsService(
  prisma: PrismaClient,
  deps: { storage: DocumentStorage; release: string },
): AdminOperationsService {
  return {
    async storage(auth) {
      const tenantId = auth.tenant_id;
      const [totalCount, totalSize, missingBytes, sections, types, duplicates] = await Promise.all([
        prisma.document.count({ where: { tenant_id: tenantId, deleted_at: null } }),
        prisma.document.aggregate({
          where: { tenant_id: tenantId, deleted_at: null },
          _sum: { size_bytes: true },
        }),
        prisma.document.count({
          where: { tenant_id: tenantId, deleted_at: null, OR: [{ size_bytes: null }, { sha256: null }] },
        }),
        prisma.document.groupBy({
          by: ['section_code'],
          where: { tenant_id: tenantId, deleted_at: null },
          _count: { _all: true },
          _sum: { size_bytes: true },
          orderBy: { section_code: 'asc' },
        }),
        prisma.document.groupBy({
          by: ['document_type_id'],
          where: { tenant_id: tenantId, deleted_at: null },
          _count: { _all: true },
          _sum: { size_bytes: true },
          orderBy: { document_type_id: 'asc' },
        }),
        prisma.$queryRaw<Array<{ hash_groups: bigint | number; hash_rows: bigint | number }>>`
          SELECT COUNT(*) AS hash_groups, COALESCE(SUM(c), 0) AS hash_rows
          FROM (
            SELECT sha256, COUNT(*) AS c
            FROM document
            WHERE tenant_id = ${tenantId}
              AND deleted_at IS NULL
              AND sha256 IS NOT NULL
            GROUP BY sha256
            HAVING COUNT(*) > 1
          ) AS duplicate_hashes
        `,
      ]);

      const typeIds = types.flatMap((row) => (row.document_type_id === null ? [] : [row.document_type_id]));
      const typeRows =
        typeIds.length === 0
          ? []
          : await prisma.documentType.findMany({
              where: { id: { in: typeIds } },
              select: { id: true, name_en: true },
            });
      const typeNames = new Map(typeRows.map((row) => [String(row.id), row.name_en]));

      const sectionData: AdminStorageSection[] = sections.map((row) => ({
        section_code: row.section_code,
        documents: row._count._all,
        size_bytes: number(row._sum.size_bytes),
      }));
      const sectionOrder = ['INITIAL', 'ADJUSTER', 'EDITED', 'FINAL'];
      sectionData.sort((left, right) => {
        const leftRank = sectionOrder.indexOf(left.section_code);
        const rightRank = sectionOrder.indexOf(right.section_code);
        return (leftRank === -1 ? 99 : leftRank) - (rightRank === -1 ? 99 : rightRank);
      });
      const typeData: AdminStorageType[] = types.map((row) => ({
        document_type_id: row.document_type_id === null ? null : Number(row.document_type_id),
        name:
          row.document_type_id === null ? 'No type' : (typeNames.get(String(row.document_type_id)) ?? 'Unknown type'),
        documents: row._count._all,
        size_bytes: number(row._sum.size_bytes),
      }));

      return {
        provider: deps.storage.describe(),
        total_documents: totalCount,
        total_size_bytes: number(totalSize._sum.size_bytes),
        missing_bytes: missingBytes,
        duplicate_hash_groups: number(duplicates[0]?.hash_groups),
        duplicate_rows: number(duplicates[0]?.hash_rows),
        sections: sectionData,
        types: typeData,
        generated_at: new Date().toISOString(),
      };
    },

    async status(auth) {
      const start = Date.now();
      let dbOk = true;
      try {
        await prisma.$queryRaw`SELECT 1`;
      } catch {
        dbOk = false;
      }
      const latency = Date.now() - start;

      if (!dbOk) {
        return {
          api: {
            status: 'ok',
            uptime_s: Math.round(process.uptime()),
            release: deps.release,
            node: process.version,
          },
          db: { status: 'error', latency_ms: latency },
          worker_last_run: null,
          outbox: { queued: 0, failed: 0, sending: 0, sent_24h: 0 },
          documents: { total: 0, missing_bytes: 0 },
          generated_at: new Date().toISOString(),
        };
      }

      const [workerLastRun, outbox, documentsTotal, documentsMissing] = await Promise.all([
        prisma.jobRun.findFirst({
          orderBy: { started_at: 'desc' },
          select: { job_code: true, status: true, started_at: true, finished_at: true },
        }),
        outboxSummary(prisma, auth.tenant_id),
        prisma.document.count({ where: { tenant_id: auth.tenant_id, deleted_at: null } }),
        prisma.document.count({ where: { tenant_id: auth.tenant_id, deleted_at: null, size_bytes: null } }),
      ]);

      return {
        api: {
          status: 'ok',
          uptime_s: Math.round(process.uptime()),
          release: deps.release,
          node: process.version,
        },
        db: { status: 'ok', latency_ms: latency },
        worker_last_run: workerLastRun
          ? {
              job_code: workerLastRun.job_code,
              status: workerLastRun.status,
              started_at: workerLastRun.started_at.toISOString(),
              finished_at: workerLastRun.finished_at?.toISOString() ?? null,
            }
          : null,
        outbox,
        documents: { total: documentsTotal, missing_bytes: documentsMissing },
        generated_at: new Date().toISOString(),
      };
    },
  };
}

import { Prisma } from '../generated/prisma/client.js';

import { CLAIMABLE_PHASES } from './section-a.js';

import type { PrismaClient } from '../generated/prisma/client.js';

/**
 * The current-month forecast is a real PRE-DRAFT group per adjuster, so it can be edited and becomes Active on day 1.
 * Materialise the missing groups from the casefiles already invoiced in the month. This is idempotent and SYSTEM-audited;
 * a later invoice in the same month is picked up by the live Section A derivation, not by a second group.
 */
export async function ensureCurrentMonthForecasts(
  prisma: PrismaClient,
  tenantId: bigint,
  month: string,
  processingMonth: string,
): Promise<number> {
  const start = new Date(`${month}-01T00:00:00.000Z`);
  const next = new Date(start);
  next.setUTCMonth(next.getUTCMonth() + 1);

  const invoices = await prisma.casefile.findMany({
    where: {
      tenant_id: tenantId,
      deleted_at: null,
      phase: { in: [...CLAIMABLE_PHASES] },
      invoiced_at: { gte: start, lt: next },
      claim: { isNot: null },
    },
    select: { claim: { select: { adjuster_id: true } } },
  });

  const adjusterIds = [...new Set(invoices.flatMap((row) => (row.claim ? [row.claim.adjuster_id] : [])))];
  if (adjusterIds.length === 0) return 0;

  const existing = await prisma.monthlyClaimGroup.findMany({
    where: { tenant_id: tenantId, month, adjuster_id: { in: adjusterIds } },
    select: { adjuster_id: true },
  });
  const existingIds = new Set(existing.map((row) => String(row.adjuster_id)));
  const missing = adjusterIds.filter((id) => !existingIds.has(String(id)));
  if (missing.length === 0) return 0;

  const branches = await prisma.userBranch.findMany({
    where: { user_id: { in: missing } },
    select: { user_id: true, branch_id: true },
    orderBy: { branch_id: 'asc' },
  });
  const branchByUser = new Map<string, bigint>();
  for (const row of branches) {
    if (!branchByUser.has(String(row.user_id))) branchByUser.set(String(row.user_id), row.branch_id);
  }

  let created = 0;
  for (const adjusterId of missing) {
    try {
      const group = await prisma.monthlyClaimGroup.create({
        data: {
          tenant_id: tenantId,
          adjuster_id: adjusterId,
          month,
          processing_month: processingMonth,
          status: 'PRE-DRAFT',
          branch_id: branchByUser.get(String(adjusterId)) ?? null,
        },
        select: { id: true },
      });
      await prisma.claimEvent.create({
        data: {
          tenant_id: tenantId,
          group_id: group.id,
          event_code: 'FORECAST_CREATED',
          source: 'SYSTEM',
          payload: { month, processing_month: processingMonth },
        },
      });
      created += 1;
    } catch (error) {
      // Another request may have created the group between our lookup and this insert.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') continue;
      throw error;
    }
  }

  return created;
}

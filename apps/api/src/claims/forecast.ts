import { Prisma } from '../generated/prisma/client.js';

import { CLAIMABLE_PHASES } from './section-a.js';

import type { PrismaClient } from '../generated/prisma/client.js';

/**
 * The current-month forecast is a real PRE-DRAFT group per adjuster, so it can be edited and becomes Active on day 1.
 * Materialise the missing groups from the casefiles already invoiced in the month. This is idempotent and SYSTEM-audited;
 * a later invoice in the same month is picked up by the live Section A derivation, not by a second group.
 *
 * A forecast for invoice month M is processed in month M+1: it must stay PRE-DRAFT for all of M and only the day-1
 * calendar job of M+1 may activate it. Deriving the processing month here keeps every caller on that rule.
 */
export async function ensureCurrentMonthForecasts(
  prisma: PrismaClient,
  tenantId: bigint,
  month: string,
): Promise<number> {
  const start = new Date(`${month}-01T00:00:00.000Z`);
  const next = new Date(start);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const processingMonth = next.toISOString().slice(0, 7);

  const [invoices, monthGroups] = await Promise.all([
    prisma.casefile.findMany({
      where: {
        tenant_id: tenantId,
        deleted_at: null,
        phase: { in: [...CLAIMABLE_PHASES] },
        invoiced_at: { gte: start, lt: next },
        claim: { isNot: null },
      },
      select: { claim: { select: { adjuster_id: true } } },
    }),
    prisma.monthlyClaimGroup.findMany({
      where: { tenant_id: tenantId, month },
      select: {
        id: true,
        adjuster_id: true,
        status: true,
        processing_month: true,
        activated_at: true,
        submitted_at: true,
        stage_due_at: true,
        hold_until: true,
        correction_open: true,
        returned_from: true,
        return_reason: true,
        unlocked_by: true,
        unlocked_at: true,
        row_version: true,
      },
    }),
  ]);

  /**
   * Repair a forecast that was activated or forwarded before its month. A current-month group is always PRE-DRAFT
   * with the following processing month; if an earlier calendar run used the wrong deadline, put it back before the
   * Current tab and the worker see it. Only the current month is repaired, so an activated previous month is untouched.
   */
  const repairable = new Set([
    'PRE-DRAFT',
    'DRAFT',
    'MANAGER_REVIEW',
    'MANAGER_APPROVED',
    'PAYROLL_CLERK_REVIEW',
    'PAYROLL_CLERK_APPROVED',
    'PAYROLL_MANAGER_REVIEW',
  ]);
  for (const group of monthGroups) {
    const wrongProcessing = group.processing_month !== processingMonth;
    const wrongStatus = group.status !== 'PRE-DRAFT';
    const dirty =
      group.activated_at !== null ||
      group.submitted_at !== null ||
      group.stage_due_at !== null ||
      group.hold_until !== null ||
      group.correction_open;
    if (!wrongProcessing && !wrongStatus && !dirty) continue;
    if (!repairable.has(group.status)) continue;

    const updated = await prisma.monthlyClaimGroup.updateMany({
      where: { id: group.id, status: group.status, row_version: group.row_version },
      data: {
        status: 'PRE-DRAFT',
        processing_month: processingMonth,
        activated_at: null,
        submitted_at: null,
        stage_due_at: null,
        hold_until: null,
        correction_open: false,
        returned_from: null,
        return_reason: null,
        unlocked_by: null,
        unlocked_at: null,
        row_version: { increment: 1 },
      },
    });
    if (updated.count === 0) continue;

    await prisma.claimEvent.create({
      data: {
        tenant_id: tenantId,
        group_id: group.id,
        event_code: 'FORECAST_REPAIRED',
        source: 'SYSTEM',
        payload: {
          from: group.status,
          to: 'PRE-DRAFT',
          old_processing_month: group.processing_month,
          processing_month: processingMonth,
        },
      },
    });
  }

  const adjusterIds = [...new Set(invoices.flatMap((row) => (row.claim ? [row.claim.adjuster_id] : [])))];
  if (adjusterIds.length === 0) return 0;

  const existingIds = new Set(monthGroups.map((row) => String(row.adjuster_id)));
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

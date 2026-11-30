import type { PrismaClient } from '../generated/prisma/client.js';

/**
 * The 1/6/9/13 claim calendar. The worker runs it periodically, and the claims list runs a tenant catch-up so a missed
 * midnight run does not leave a group in the wrong stage. Every action is conditional on `row_version`, so the worker
 * and a page load cannot both advance the same group.
 */

export type ClaimCalendarSettings = {
  adjusterLockDay: number;
  managerForwardDay: number;
  payrollForwardDay: number;
  correctionHours: number;
  /** `jobs.claims.enabled`; false freezes the 1/6/9/13 transitions without stopping the worker. */
  enabled: boolean;
};

export type ClaimCalendarResult = {
  activated: number;
  locked: number;
  managerForwarded: number;
  payrollForwarded: number;
  deadlinesSet: number;
  skipped: number;
};

const DEFAULT_SETTINGS: ClaimCalendarSettings = {
  adjusterLockDay: 6,
  managerForwardDay: 9,
  payrollForwardDay: 13,
  correctionHours: 24,
  enabled: true,
};

const ACTIVE_STATUSES = [
  'PRE-DRAFT',
  'DRAFT',
  'MANAGER_REVIEW',
  'MANAGER_APPROVED',
  'PAYROLL_CLERK_REVIEW',
  'PAYROLL_CLERK_APPROVED',
] as const;

function currentInvoiceMonth(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  return `${year}-${month}`;
}

function nextMonth(month: string): string {
  const start = new Date(`${month}-01T00:00:00.000Z`);
  start.setUTCMonth(start.getUTCMonth() + 1);
  return start.toISOString().slice(0, 7);
}

function previousMonth(month: string): string {
  const start = new Date(`${month}-01T00:00:00.000Z`);
  start.setUTCMonth(start.getUTCMonth() - 1);
  return start.toISOString().slice(0, 7);
}

/** Day N at 00:01 Kuala Lumpur. */
function stageDueAt(month: string, day: number): Date {
  return new Date(`${month}-${String(day).padStart(2, '0')}T00:01:00+08:00`);
}

function numberSetting(value: unknown, fallback: number): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : fallback;
}

function booleanSetting(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.toLowerCase() !== 'false';
  return fallback;
}

export async function loadClaimCalendarSettings(
  prisma: PrismaClient,
  tenantId: bigint,
): Promise<ClaimCalendarSettings> {
  const rows = await prisma.setting.findMany({
    where: {
      tenant_id: tenantId,
      key: {
        in: [
          'claims.adjuster_lock_day',
          'claims.manager_review_days',
          'claims.payroll_review_days',
          'claims.correction_hours',
          'jobs.claims.enabled',
        ],
      },
    },
    select: { key: true, value: true },
  });
  const byKey = new Map(rows.map((row) => [row.key, row.value]));
  const adjusterLockDay = numberSetting(byKey.get('claims.adjuster_lock_day'), DEFAULT_SETTINGS.adjusterLockDay);
  const managerReviewDays = numberSetting(byKey.get('claims.manager_review_days'), 3);
  const payrollReviewDays = numberSetting(byKey.get('claims.payroll_review_days'), 4);
  const managerForwardDay = Math.min(28, adjusterLockDay + managerReviewDays);
  return {
    adjusterLockDay,
    managerForwardDay,
    payrollForwardDay: Math.min(28, managerForwardDay + payrollReviewDays),
    correctionHours: numberSetting(byKey.get('claims.correction_hours'), DEFAULT_SETTINGS.correctionHours),
    enabled: booleanSetting(byKey.get('jobs.claims.enabled'), DEFAULT_SETTINGS.enabled),
  };
}

type GroupRow = {
  id: bigint;
  tenant_id: bigint;
  month: string;
  processing_month: string | null;
  status: string;
  stage_due_at: Date | null;
  hold_until: Date | null;
  correction_open: boolean;
  returned_from: string | null;
  row_version: number;
};

const REVIEW_STAGES: ReadonlySet<string> = new Set(['MANAGER_REVIEW', 'PAYROLL_CLERK_REVIEW']);

function hoursFrom(now: Date, hours: number): Date {
  return new Date(now.getTime() + hours * 3600_000);
}

type Transition = {
  from: string;
  to: string;
  event: string;
  data: Record<string, unknown>;
  bucket: 'activated' | 'locked' | 'managerForwarded' | 'payrollForwarded';
};

function transitionFor(
  group: GroupRow,
  now: Date,
  currentMonth: string,
  settings: ClaimCalendarSettings,
): Transition | { deadline: Date } | null {
  const processingMonth = group.processing_month ?? nextMonth(group.month);
  if (group.hold_until !== null && group.hold_until > now) return null;
  // A correction is skipped while its window is open; once the window expires the draft returns to the reviewer.
  if (group.correction_open && group.status !== 'DRAFT') return null;

  if (group.status === 'PRE-DRAFT') {
    if (processingMonth > currentMonth) return null;
    return {
      from: 'PRE-DRAFT',
      to: 'DRAFT',
      event: 'CLAIM_ACTIVATED',
      bucket: 'activated',
      data: {
        status: 'DRAFT',
        activated_at: now,
        stage_due_at: stageDueAt(processingMonth, settings.adjusterLockDay),
        row_version: { increment: 1 },
      },
    };
  }

  if (group.status === 'DRAFT') {
    const deadline = group.stage_due_at ?? stageDueAt(processingMonth, settings.adjusterLockDay);
    if (deadline > now) return group.stage_due_at === null ? { deadline } : null;
    const back =
      group.correction_open && group.returned_from !== null && REVIEW_STAGES.has(group.returned_from)
        ? group.returned_from
        : 'MANAGER_REVIEW';
    return {
      from: 'DRAFT',
      to: back,
      event: group.correction_open ? 'CLAIM_CORRECTION_EXPIRED' : 'CLAIM_STATUS_CHANGED',
      bucket: 'locked',
      data: {
        status: back,
        submitted_at: now,
        stage_due_at: group.correction_open
          ? hoursFrom(now, settings.correctionHours)
          : stageDueAt(processingMonth, settings.managerForwardDay),
        correction_open: false,
        returned_from: null,
        return_reason: null,
        row_version: { increment: 1 },
      },
    };
  }

  if (group.status === 'MANAGER_REVIEW' || group.status === 'MANAGER_APPROVED') {
    const deadline = group.stage_due_at ?? stageDueAt(processingMonth, settings.managerForwardDay);
    if (deadline > now) return group.stage_due_at === null ? { deadline } : null;
    return {
      from: group.status,
      to: 'PAYROLL_CLERK_REVIEW',
      event: 'CLAIM_STATUS_CHANGED',
      bucket: 'managerForwarded',
      data: {
        status: 'PAYROLL_CLERK_REVIEW',
        stage_due_at: stageDueAt(processingMonth, settings.payrollForwardDay),
        row_version: { increment: 1 },
      },
    };
  }

  if (group.status === 'PAYROLL_CLERK_REVIEW' || group.status === 'PAYROLL_CLERK_APPROVED') {
    const deadline = group.stage_due_at ?? stageDueAt(processingMonth, settings.payrollForwardDay);
    if (deadline > now) return group.stage_due_at === null ? { deadline } : null;
    return {
      from: group.status,
      to: 'PAYROLL_MANAGER_REVIEW',
      event: 'CLAIM_STATUS_CHANGED',
      bucket: 'payrollForwarded',
      data: {
        status: 'PAYROLL_MANAGER_REVIEW',
        stage_due_at: null,
        row_version: { increment: 1 },
      },
    };
  }

  return null;
}

export async function runClaimCalendarForTenant(
  prisma: PrismaClient,
  tenantId: bigint,
  now = new Date(),
): Promise<ClaimCalendarResult> {
  const result: ClaimCalendarResult = {
    activated: 0,
    locked: 0,
    managerForwarded: 0,
    payrollForwarded: 0,
    deadlinesSet: 0,
    skipped: 0,
  };

  const [groups, settings] = await Promise.all([
    prisma.monthlyClaimGroup.findMany({
      where: { tenant_id: tenantId, status: { in: [...ACTIVE_STATUSES] } },
      select: {
        id: true,
        tenant_id: true,
        month: true,
        processing_month: true,
        status: true,
        stage_due_at: true,
        hold_until: true,
        correction_open: true,
        returned_from: true,
        row_version: true,
      },
    }),
    loadClaimCalendarSettings(prisma, tenantId),
  ]);
  if (groups.length === 0) return result;
  if (!settings.enabled) {
    result.skipped = groups.length;
    return result;
  }

  const currentMonth = currentInvoiceMonth(now);
  const activeInvoiceMonth = previousMonth(currentMonth);

  for (const group of groups) {
    /**
     * Historical V3 rows were migrated as DRAFT/PAYROLL_CLERK_APPROVED with no V4 deadline. The calendar must not
     * auto-forward 2023-2025 work just because its day-13 date is in the past; only the current processing month (or a
     * group explicitly given a deadline by a V4 activation/resume) is live.
     */
    if (group.status !== 'PRE-DRAFT' && group.month < activeInvoiceMonth && group.stage_due_at === null) {
      result.skipped += 1;
      continue;
    }

    const action = transitionFor(group as GroupRow, now, currentMonth, settings);
    if (action === null) continue;
    if ('deadline' in action) {
      const updated = await prisma.monthlyClaimGroup.updateMany({
        where: { id: group.id, status: group.status, row_version: group.row_version },
        data: { stage_due_at: action.deadline },
      });
      if (updated.count > 0) result.deadlinesSet += 1;
      continue;
    }

    const updated = await prisma.monthlyClaimGroup.updateMany({
      where: { id: group.id, status: group.status, row_version: group.row_version },
      data: action.data,
    });
    if (updated.count === 0) {
      result.skipped += 1;
      continue;
    }

    await prisma.claimEvent.create({
      data: {
        tenant_id: group.tenant_id,
        group_id: group.id,
        event_code: action.event,
        source: 'SYSTEM',
        payload: {
          from: action.from,
          to: action.to,
          auto: true,
          month: group.month,
          processing_month: group.processing_month ?? nextMonth(group.month),
        },
      },
    });
    result[action.bucket] += 1;
  }

  return result;
}

/** Worker entry point: every tenant with an active claim, one job run only when something moved. */
export async function runClaimCalendar(prisma: PrismaClient, now = new Date()): Promise<ClaimCalendarResult> {
  const tenants = await prisma.monthlyClaimGroup.findMany({
    where: { status: { in: [...ACTIVE_STATUSES] } },
    select: { tenant_id: true },
    distinct: ['tenant_id'],
  });

  const total: ClaimCalendarResult = {
    activated: 0,
    locked: 0,
    managerForwarded: 0,
    payrollForwarded: 0,
    deadlinesSet: 0,
    skipped: 0,
  };

  for (const { tenant_id } of tenants) {
    const result = await runClaimCalendarForTenant(prisma, tenant_id, now);
    for (const key of Object.keys(total) as Array<keyof ClaimCalendarResult>) total[key] += result[key];
  }

  return total;
}

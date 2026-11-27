import type { PrismaClient } from '../generated/prisma/client.js';
import type { CasefileSummary } from '@aasb/contracts';

/**
 * TAT is based on V3's DAYS column: whole calendar days since the file was assigned/received, judged against the
 * effective-dated threshold for the file's insurer + classification. The date arithmetic is in Kuala Lumpur, not UTC.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const KL_OFFSET_MS = 8 * 60 * 60 * 1000;

export type TatRule = {
  insurer_id: bigint;
  file_classification_id: bigint;
  alert_days: number;
  max_days: number;
  effective_from: Date;
  effective_to: Date | null;
};

type TatSource = {
  insurer_id: bigint | null;
  file_classification_id: bigint | null;
  received_at: Date | null;
  insurer_assigned_at: Date | null;
  created_at: Date;
  closed_at: Date | null;
  cancelled_at: Date | null;
};

export function loadTatRules(prisma: PrismaClient, tenantId: bigint): Promise<TatRule[]> {
  return prisma.tatThreshold.findMany({
    where: { tenant_id: tenantId },
    orderBy: { effective_from: 'desc' },
    select: {
      insurer_id: true,
      file_classification_id: true,
      alert_days: true,
      max_days: true,
      effective_from: true,
      effective_to: true,
    },
  });
}

function calendarDay(value: Date): number {
  return Math.floor((value.getTime() + KL_OFFSET_MS) / DAY_MS);
}

export type TatResult = {
  days_open: number;
  tat_alert_days: number | null;
  tat_max_days: number | null;
  tat_state: CasefileSummary['tat_state'];
};

export function tatFor(row: TatSource, rules: readonly TatRule[], now: Date): TatResult {
  const startedAt = row.received_at ?? row.insurer_assigned_at ?? row.created_at;
  // A closed or cancelled file stops counting on the day it left the working queue.
  const endedAt = row.closed_at ?? row.cancelled_at ?? now;
  const daysOpen = Math.max(0, calendarDay(endedAt) - calendarDay(startedAt));

  if (row.insurer_id === null || row.file_classification_id === null) {
    return { days_open: daysOpen, tat_alert_days: null, tat_max_days: null, tat_state: 'none' };
  }

  const startDay = calendarDay(startedAt);
  const rule = rules.find(
    (candidate) =>
      candidate.insurer_id === row.insurer_id &&
      candidate.file_classification_id === row.file_classification_id &&
      calendarDay(candidate.effective_from) <= startDay &&
      (candidate.effective_to === null || calendarDay(candidate.effective_to) >= startDay),
  );

  if (!rule) {
    return { days_open: daysOpen, tat_alert_days: null, tat_max_days: null, tat_state: 'none' };
  }

  return {
    days_open: daysOpen,
    tat_alert_days: rule.alert_days,
    tat_max_days: rule.max_days,
    tat_state: daysOpen >= rule.max_days ? 'overdue' : daysOpen >= rule.alert_days ? 'alert' : 'ok',
  };
}

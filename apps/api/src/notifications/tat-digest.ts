import { loadTatRules, tatFor } from '../casefiles/tat.js';

import { queueUserNotification } from './queue.js';

import type { PrismaClient } from '../generated/prisma/client.js';

/** The nightly TAT digest. The worker queues one per recipient per Malaysia business day. */
export const TAT_DIGEST_TEMPLATE = 'TAT_OVERDUE_DIGEST';
export const TAT_DIGEST_JOB = 'notifications.tat_digest';

const KL_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_FILES_IN_PAYLOAD = 20;

export type TatDigestFile = {
  casefile_id: number;
  reference: string;
  days_open: number;
  max_days: number;
};

export type TatDigestResult = {
  tenants: number;
  overdue: number;
  recipients: number;
};

type DigestSource = {
  casefileId: bigint;
  reference: string;
  daysOpen: number;
  maxDays: number;
  branchId: bigint | null;
  adjusterIds: bigint[];
};

type BranchManager = { id: bigint; branchIds: bigint[] };

/** Midnight to 23:59 in Kuala Lumpur. The first minute is reserved for the day rollover. */
export function isTatDigestWindow(now: Date): boolean {
  const shifted = new Date(now.getTime() + KL_OFFSET_MS);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes() >= 1;
}

export function klDayKey(now: Date): string {
  return new Date(now.getTime() + KL_OFFSET_MS).toISOString().slice(0, 10);
}

/** The UTC window for one Kuala Lumpur business day, used to make the digest idempotent. */
export function klDayRange(now: Date): { start: Date; end: Date } {
  const start = new Date(Date.parse(`${klDayKey(now)}T00:00:00.000Z`) - KL_OFFSET_MS);
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

/**
 * One digest per person: active adjusters see their files, branch managers see every overdue file in their branch.
 * A file shared between an adjuster and a manager still appears once for that person.
 */
export function groupTatDigestSources(
  sources: readonly DigestSource[],
  managers: readonly BranchManager[],
): Map<string, { userId: bigint; files: TatDigestFile[] }> {
  const byUser = new Map<string, { userId: bigint; files: TatDigestFile[] }>();

  function add(userId: bigint, source: DigestSource): void {
    const key = String(userId);
    const existing = byUser.get(key) ?? { userId, files: [] };
    if (!existing.files.some((file) => file.casefile_id === Number(source.casefileId))) {
      existing.files.push({
        casefile_id: Number(source.casefileId),
        reference: source.reference,
        days_open: source.daysOpen,
        max_days: source.maxDays,
      });
    }
    byUser.set(key, existing);
  }

  for (const source of sources) {
    for (const adjusterId of source.adjusterIds) add(adjusterId, source);
    if (source.branchId !== null) {
      for (const manager of managers) {
        if (manager.branchIds.includes(source.branchId)) add(manager.id, source);
      }
    }
  }

  for (const entry of byUser.values()) {
    entry.files.sort((left, right) => right.days_open - left.days_open || left.casefile_id - right.casefile_id);
  }

  return byUser;
}

function settingIsOn(value: unknown): boolean {
  return value === true;
}

/**
 * Runs at most one digest per recipient per Malaysia day. The `jobs.tat_alerts.enabled` switch is deliberately
 * off by default; with it off this job reads one setting and does nothing.
 */
export async function runTatDigestOnce(prisma: PrismaClient, now = new Date()): Promise<TatDigestResult> {
  if (!isTatDigestWindow(now)) return { tenants: 0, overdue: 0, recipients: 0 };

  const jobSettings = await prisma.setting.findMany({
    where: { key: 'jobs.tat_alerts.enabled' },
    select: { tenant_id: true, value: true },
  });
  const tenants = jobSettings
    .filter((row) => row.tenant_id !== null && settingIsOn(row.value))
    .map((row) => row.tenant_id as bigint);
  if (tenants.length === 0) return { tenants: 0, overdue: 0, recipients: 0 };

  const notificationSettings = await prisma.setting.findMany({
    where: { tenant_id: { in: tenants }, key: 'notifications.enabled' },
    select: { tenant_id: true, value: true },
  });
  const notificationsOff = new Set(
    notificationSettings.filter((row) => row.value === false).map((row) => String(row.tenant_id)),
  );

  let overdueTotal = 0;
  let recipients = 0;
  const dayKey = klDayKey(now);
  const { start, end } = klDayRange(now);

  for (const tenantId of tenants) {
    if (notificationsOff.has(String(tenantId))) continue;

    const rules = await loadTatRules(prisma, tenantId);
    const casefiles = await prisma.casefile.findMany({
      where: { tenant_id: tenantId, deleted_at: null, closed_at: null, cancelled_at: null },
      select: {
        id: true,
        claim_no: true,
        reference_no: true,
        branch_id: true,
        insurer_id: true,
        file_classification_id: true,
        received_at: true,
        insurer_assigned_at: true,
        created_at: true,
        closed_at: true,
        cancelled_at: true,
        assignments: {
          where: { ended_at: null, role_type: 'ADJUSTER' },
          select: { user_id: true },
        },
      },
    });

    const sources: DigestSource[] = [];
    for (const casefile of casefiles) {
      const tat = tatFor(casefile, rules, now);
      if (tat.tat_state !== 'overdue' || tat.tat_max_days === null) continue;
      sources.push({
        casefileId: casefile.id,
        reference: casefile.reference_no ?? casefile.claim_no ?? `#${String(casefile.id)}`,
        daysOpen: tat.days_open,
        maxDays: tat.tat_max_days,
        branchId: casefile.branch_id,
        adjusterIds: casefile.assignments.map((assignment) => assignment.user_id),
      });
    }
    overdueTotal += sources.length;
    if (sources.length === 0) continue;

    const branchIds = [...new Set(sources.flatMap((source) => (source.branchId === null ? [] : [source.branchId])))];
    const managers =
      branchIds.length === 0
        ? []
        : await prisma.user.findMany({
            where: {
              tenant_id: tenantId,
              is_active: true,
              deleted_at: null,
              user_branches: { some: { branch_id: { in: branchIds } } },
              user_roles: { some: { role: { code: 'branchmanager' } } },
            },
            select: { id: true, user_branches: { select: { branch_id: true } } },
          });
    const managerRows: BranchManager[] = managers.map((manager) => ({
      id: manager.id,
      branchIds: manager.user_branches.map((entry) => entry.branch_id),
    }));

    const grouped = groupTatDigestSources(sources, managerRows);
    const existing = await prisma.notification.findMany({
      where: {
        tenant_id: tenantId,
        template_code: TAT_DIGEST_TEMPLATE,
        created_at: { gte: start, lt: end },
      },
      select: { user_id: true },
    });
    const alreadySent = new Set(existing.map((row) => String(row.user_id)));

    for (const [key, digest] of grouped) {
      if (alreadySent.has(key)) continue;
      const files = digest.files;
      await prisma.$transaction(async (tx) => {
        await queueUserNotification(tx, {
          tenantId,
          userId: digest.userId,
          templateCode: TAT_DIGEST_TEMPLATE,
          payload: {
            date: dayKey,
            count: files.length,
            files: files.slice(0, MAX_FILES_IN_PAYLOAD),
            remaining: Math.max(0, files.length - MAX_FILES_IN_PAYLOAD),
          },
        });
      });
      recipients += 1;
    }
  }

  return { tenants: tenants.length, overdue: overdueTotal, recipients };
}

import { PHASES } from '@aasb/contracts';

import { loadTatRules, tatFor } from '../casefiles/tat.js';
import { AppError } from '../http/errors.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { DirectorBranchRow, DirectorDashboard, DirectorInsurerRow } from '@aasb/contracts';

const ACTIVE_PHASE_SET = new Set<string>(PHASES.filter((phase) => !phase.is_archived).map((phase) => phase.code));
const KL_OFFSET_MS = 8 * 60 * 60 * 1000;

const DEFINITIONS: Record<string, string> = {
  active_files: 'Casefiles in an active phase, tenant-wide.',
  new_this_month: 'Files received in the current Kuala Lumpur month.',
  closed_this_month: 'Files with a closure date in the current Kuala Lumpur month.',
  average_open_days: 'Average calendar days open for active files.',
  average_days_to_close: 'Average calendar days from assignment to closure for files closed in the trend window.',
  tat_alert: 'Active files at or after the alert threshold but below the maximum.',
  tat_overdue: 'Active files at or past the maximum TAT.',
  tat_compliance_pct: 'Active files with a TAT threshold that are not overdue, as a percentage.',
  invoiced_mtd: 'Invoice total captured in the current Kuala Lumpur month.',
  invoiced_ytd: 'Invoice total captured in the current Kuala Lumpur year.',
};

function monthKey(value: Date | null): string | null {
  if (!value) return null;
  return new Date(value.getTime() + KL_OFFSET_MS).toISOString().slice(0, 7);
}

function currentMonth(now: Date): string {
  return new Date(now.getTime() + KL_OFFSET_MS).toISOString().slice(0, 7);
}

function currentYear(now: Date): string {
  return new Date(now.getTime() + KL_OFFSET_MS).toISOString().slice(0, 4);
}

function lastMonths(now: Date, count: number): string[] {
  const shifted = new Date(now.getTime() + KL_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(year, month - (count - 1 - index), 1));
    return date.toISOString().slice(0, 7);
  });
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
}

function pct(part: number, whole: number): number | null {
  if (whole === 0) return null;
  return Math.round((part / whole) * 1000) / 10;
}

function money(value: unknown): number {
  return Number(value ?? 0);
}

export type DirectorDashboardService = {
  get(auth: AuthContext): Promise<DirectorDashboard>;
};

export function createDirectorDashboardService(prisma: PrismaClient): DirectorDashboardService {
  return {
    async get(auth) {
      if (!auth.permissions.includes('dashboard.director.view')) {
        throw AppError.forbidden('Missing permission: dashboard.director.view');
      }

      const now = new Date();
      const month = currentMonth(now);
      const year = currentYear(now);
      const trendMonths = lastMonths(now, 12);
      const [rows, rules, branches, departments, insurers] = await Promise.all([
        prisma.casefile.findMany({
          where: { tenant_id: auth.tenant_id, deleted_at: null },
          select: {
            id: true,
            phase: true,
            work_state: true,
            branch_id: true,
            department_id: true,
            insurer_id: true,
            file_classification_id: true,
            received_at: true,
            insurer_assigned_at: true,
            created_at: true,
            closed_at: true,
            cancelled_at: true,
            invoiced_at: true,
            invoice_total: true,
          },
        }),
        loadTatRules(prisma, auth.tenant_id),
        prisma.branch.findMany({ where: { tenant_id: auth.tenant_id }, select: { id: true, code: true, name: true } }),
        prisma.department.findMany({
          where: { tenant_id: auth.tenant_id },
          select: { id: true, code: true, name: true },
        }),
        prisma.insurer.findMany({ where: { tenant_id: auth.tenant_id }, select: { id: true, name: true } }),
      ]);

      const branchById = new Map(branches.map((row) => [String(row.id), row]));
      const departmentById = new Map(departments.map((row) => [String(row.id), row]));
      const insurerById = new Map(insurers.map((row) => [String(row.id), row]));

      const active = rows.filter((row) => ACTIVE_PHASE_SET.has(row.phase));
      const activeTat = active.map((row) => ({ row, tat: tatFor(row, rules, now) }));
      const activeWithThreshold = activeTat.filter((entry) => entry.tat.tat_max_days !== null);
      const overdue = activeWithThreshold.filter((entry) => entry.tat.tat_state === 'overdue').length;
      const alert = activeWithThreshold.filter((entry) => entry.tat.tat_state === 'alert').length;

      const closedWindow = rows.filter(
        (row) => row.closed_at !== null && trendMonths.includes(monthKey(row.closed_at) ?? ''),
      );
      const closedThisMonth = rows.filter((row) => monthKey(row.closed_at) === month);
      const newThisMonth = rows.filter(
        (row) => monthKey(row.received_at ?? row.insurer_assigned_at ?? row.created_at) === month,
      );
      const invoicedMtd = rows
        .filter((row) => monthKey(row.invoiced_at) === month)
        .reduce((sum, row) => sum + money(row.invoice_total), 0);
      const invoicedYtd = rows
        .filter((row) => monthKey(row.invoiced_at)?.startsWith(year) === true)
        .reduce((sum, row) => sum + money(row.invoice_total), 0);

      const branchMap = new Map<string, DirectorBranchRow>();
      const departmentMap = new Map<
        string,
        { id: number; code: string; name: string; active: number; overdue: number; invoiced_mtd: number }
      >();
      const insurerMap = new Map<string, DirectorInsurerRow>();
      const branchThreshold = new Map<string, { total: number; overdue: number }>();
      const insurerThreshold = new Map<string, { total: number; overdue: number }>();
      const branchCloseDays = new Map<string, number[]>();
      const insurerCloseDays = new Map<string, number[]>();
      const trendMap = new Map<string, { month: string; received: number; closed: number; invoiced: number }>(
        trendMonths.map((key) => [key, { month: key, received: 0, closed: 0, invoiced: 0 }]),
      );

      for (const entry of activeTat) {
        const { row, tat } = entry;
        if (row.branch_id !== null) {
          const ref = branchById.get(String(row.branch_id));
          if (ref) {
            const current = branchMap.get(String(ref.id)) ?? {
              id: Number(ref.id),
              code: ref.code,
              name: ref.name,
              active: 0,
              closed_mtd: 0,
              average_days_to_close: null,
              tat_compliance_pct: null,
              tat_overdue: 0,
            };
            current.active += 1;
            if (tat.tat_state === 'overdue') current.tat_overdue += 1;
            if (tat.tat_max_days !== null) {
              const threshold = branchThreshold.get(String(ref.id)) ?? { total: 0, overdue: 0 };
              threshold.total += 1;
              if (tat.tat_state === 'overdue') threshold.overdue += 1;
              branchThreshold.set(String(ref.id), threshold);
            }
            branchMap.set(String(ref.id), current);
          }
        }
        if (row.department_id !== null) {
          const ref = departmentById.get(String(row.department_id));
          if (ref) {
            const current = departmentMap.get(String(ref.id)) ?? {
              id: Number(ref.id),
              code: ref.code,
              name: ref.name,
              active: 0,
              overdue: 0,
              invoiced_mtd: 0,
            };
            current.active += 1;
            if (tat.tat_state === 'overdue') current.overdue += 1;
            departmentMap.set(String(ref.id), current);
          }
        }
        if (row.insurer_id !== null) {
          const ref = insurerById.get(String(row.insurer_id));
          if (ref) {
            const current = insurerMap.get(String(ref.id)) ?? {
              id: Number(ref.id),
              name: ref.name,
              active: 0,
              closed_mtd: 0,
              average_days_to_close: null,
              tat_compliance_pct: null,
              tat_overdue: 0,
            };
            current.active += 1;
            if (tat.tat_state === 'overdue') current.tat_overdue += 1;
            if (tat.tat_max_days !== null) {
              const threshold = insurerThreshold.get(String(ref.id)) ?? { total: 0, overdue: 0 };
              threshold.total += 1;
              if (tat.tat_state === 'overdue') threshold.overdue += 1;
              insurerThreshold.set(String(ref.id), threshold);
            }
            insurerMap.set(String(ref.id), current);
          }
        }
      }

      for (const row of closedThisMonth) {
        if (row.branch_id !== null) {
          const ref = branchById.get(String(row.branch_id));
          if (ref) {
            const current = branchMap.get(String(ref.id));
            if (current) current.closed_mtd += 1;
          }
        }
        if (row.insurer_id !== null) {
          const ref = insurerById.get(String(row.insurer_id));
          if (ref) {
            const current = insurerMap.get(String(ref.id));
            if (current) current.closed_mtd += 1;
          }
        }
      }

      for (const row of rows.filter((entry) => monthKey(entry.invoiced_at) === month)) {
        if (row.department_id !== null) {
          const ref = departmentById.get(String(row.department_id));
          if (ref) {
            const current = departmentMap.get(String(ref.id));
            if (current) current.invoiced_mtd += money(row.invoice_total);
          }
        }
      }

      for (const row of rows) {
        const receivedMonth = monthKey(row.received_at ?? row.insurer_assigned_at ?? row.created_at);
        if (receivedMonth) {
          const point = trendMap.get(receivedMonth);
          if (point) point.received += 1;
        }
        const closedMonth = monthKey(row.closed_at);
        if (closedMonth) {
          const point = trendMap.get(closedMonth);
          if (point) point.closed += 1;
        }
        const invoicedMonth = monthKey(row.invoiced_at);
        if (invoicedMonth) {
          const point = trendMap.get(invoicedMonth);
          if (point) point.invoiced += money(row.invoice_total);
        }
      }

      const closeDays = closedWindow.map((row) => tatFor(row, rules, now).days_open);
      for (const row of closedWindow) {
        const days = tatFor(row, rules, now).days_open;
        if (row.branch_id !== null) {
          const key = String(row.branch_id);
          const list = branchCloseDays.get(key) ?? [];
          list.push(days);
          branchCloseDays.set(key, list);
        }
        if (row.insurer_id !== null) {
          const key = String(row.insurer_id);
          const list = insurerCloseDays.get(key) ?? [];
          list.push(days);
          insurerCloseDays.set(key, list);
        }
      }

      const branchesResult = [...branchMap.values()]
        .map((row) => ({
          ...row,
          average_days_to_close: average(branchCloseDays.get(String(row.id)) ?? []),
          tat_compliance_pct: pct(
            Math.max(
              0,
              (branchThreshold.get(String(row.id))?.total ?? 0) - (branchThreshold.get(String(row.id))?.overdue ?? 0),
            ),
            branchThreshold.get(String(row.id))?.total ?? 0,
          ),
        }))
        .sort((left, right) => right.active - left.active || left.name.localeCompare(right.name, 'en'));
      const insurerResult = [...insurerMap.values()]
        .map((row) => ({
          ...row,
          average_days_to_close: average(insurerCloseDays.get(String(row.id)) ?? []),
          tat_compliance_pct: pct(
            Math.max(
              0,
              (insurerThreshold.get(String(row.id))?.total ?? 0) - (insurerThreshold.get(String(row.id))?.overdue ?? 0),
            ),
            insurerThreshold.get(String(row.id))?.total ?? 0,
          ),
        }))
        .sort((left, right) => right.active - left.active || left.name.localeCompare(right.name, 'en'));
      const departmentResult = [...departmentMap.values()].sort(
        (left, right) => right.active - left.active || left.name.localeCompare(right.name, 'en'),
      );

      return {
        generated_at: now.toISOString(),
        definitions: DEFINITIONS,
        pulse: {
          active_files: active.length,
          new_this_month: newThisMonth.length,
          closed_this_month: closedThisMonth.length,
          average_open_days: average(activeTat.map((entry) => entry.tat.days_open)),
          average_days_to_close: average(closeDays),
          tat_alert: alert,
          tat_overdue: overdue,
          tat_compliance_pct: pct(activeWithThreshold.length - overdue, activeWithThreshold.length),
        },
        invoiced_mtd: invoicedMtd.toFixed(2),
        invoiced_ytd: invoicedYtd.toFixed(2),
        branches: branchesResult,
        departments: departmentResult.map((row) => ({ ...row, invoiced_mtd: row.invoiced_mtd.toFixed(2) })),
        insurers: insurerResult,
        trend: [...trendMap.values()].map((point) => ({ ...point, invoiced: point.invoiced.toFixed(2) })),
      };
    },
  };
}

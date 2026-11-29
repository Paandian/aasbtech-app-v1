import { legacyStageFor } from '@aasb/contracts';

import { exportStageLabel } from '../casefiles/excel.js';
import { loadTatRules } from '../casefiles/tat.js';
import { casefileWhere, resolveCasefileScope } from '../scope/casefile-scope.js';

import type { AuthContext } from '../auth/context.js';
import type { TatRule } from '../casefiles/tat.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';

export const DAY_MS = 24 * 60 * 60 * 1000;
const KL_OFFSET_MS = 8 * 60 * 60 * 1000;

const MONTHS = [
  'JANUARY',
  'FEBRUARY',
  'MARCH',
  'APRIL',
  'MAY',
  'JUNE',
  'JULY',
  'AUGUST',
  'SEPTEMBER',
  'OCTOBER',
  'NOVEMBER',
  'DECEMBER',
] as const;

export function monthNameUpper(month: string): string {
  const monthNumber = Number(month.split('-')[1]);
  return MONTHS[monthNumber - 1] ?? month;
}

export function monthLabelTitle(month: string): string {
  const name = monthNameUpper(month);
  return name.charAt(0) + name.slice(1).toLowerCase();
}

export function monthRange(month: string): { start: Date; endExclusive: Date; endOfMonth: Date } {
  const [yearText, monthText] = month.split('-');
  const year = Number(yearText);
  const monthNumber = Number(monthText);
  return {
    start: new Date(Date.UTC(year, monthNumber - 1, 1)),
    endExclusive: new Date(Date.UTC(year, monthNumber, 1)),
    endOfMonth: new Date(Date.UTC(year, monthNumber, 0)),
  };
}

export function currentMonthKualaLumpur(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  return `${year}-${month}`;
}

export function todayKualaLumpur(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  const day = parts.find((part) => part.type === 'day')?.value ?? '';
  return `${year}-${month}-${day}`;
}

/** V3 used `toLocaleDateString("en-GB")`, i.e. dd/mm/yyyy. */
export function dateText(value: Date | null | undefined): string {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(value);
}

export function longDateText(value: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(value);
}

export function businessDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function dateOnly(value: Date | null | undefined): string {
  if (!value) return '';
  return new Date(value.getTime() + KL_OFFSET_MS).toISOString().slice(0, 10);
}

export function yearTwoDigits(value: Date | null | undefined): string {
  if (!value) return '';
  return String(new Date(value.getTime() + KL_OFFSET_MS).getUTCFullYear()).slice(-2);
}

export function yearTwoDigitsOfNumber(value: number): string {
  return String(Math.trunc(value)).slice(-2);
}

/** The V3 report reference with the id padded to six digits, using the assignment date for the year. */
export function reportReference(parts: {
  id: bigint;
  assignedAt: Date | null;
  departmentName: string | null;
  classificationCode: string | null;
  branchCode: string | null;
}): string {
  const year = parts.assignedAt ? yearTwoDigits(parts.assignedAt) : yearTwoDigitsOfNumber(new Date().getUTCFullYear());
  return `AA/${parts.departmentName ?? ''}/${parts.classificationCode ?? ''}/${String(parts.id).padStart(6, '0')}/${year}/${parts.branchCode ?? ''}`;
}

/** Ratio Calculator's shorter reference, with branch initials instead of the branch code. */
export function ratioCalculatorReference(parts: {
  id: bigint;
  assignedAt: Date | null;
  departmentName: string | null;
  branchName: string | null;
}): string {
  const initials = (parts.branchName ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
  const year = parts.assignedAt ? yearTwoDigits(parts.assignedAt) : yearTwoDigitsOfNumber(new Date().getUTCFullYear());
  return `AA/${parts.departmentName ?? ''}/${String(parts.id).padStart(6, '0')}/${year}/${initials}`;
}

export function stageText(phase: string, workState: string, legacy: string | null): string {
  return exportStageLabel(legacy ?? legacyStageFor(phase, workState));
}

export function exactTatMax(
  rules: readonly TatRule[],
  insurerId: bigint | null,
  classificationId: bigint | null,
  startedAt: Date | null,
): number | null {
  if (insurerId === null || classificationId === null || startedAt === null) return null;
  const startDay = Math.floor((startedAt.getTime() + KL_OFFSET_MS) / DAY_MS);
  const rule = rules.find(
    (candidate) =>
      candidate.insurer_id === insurerId &&
      candidate.file_classification_id === classificationId &&
      Math.floor((candidate.effective_from.getTime() + KL_OFFSET_MS) / DAY_MS) <= startDay &&
      (candidate.effective_to === null ||
        Math.floor((candidate.effective_to.getTime() + KL_OFFSET_MS) / DAY_MS) >= startDay),
  );
  return rule?.max_days ?? null;
}

export function tatRules(prisma: PrismaClient, tenantId: bigint): Promise<TatRule[]> {
  return loadTatRules(prisma, tenantId);
}

export type ReportCasefile = {
  id: bigint;
  phase: string;
  work_state: string;
  legacy_stage: string | null;
  branch_id: bigint | null;
  branch_code: string | null;
  branch_name: string | null;
  department_id: bigint | null;
  department_name: string | null;
  classification_id: bigint | null;
  classification_code: string | null;
  insurer_id: bigint | null;
  insurer_name: string | null;
  received_at: Date | null;
  insurer_assigned_at: Date | null;
  created_at: Date;
  closed_at: Date | null;
  cancelled_at: Date | null;
  invoiced_at: Date | null;
  claim_no: string | null;
  vehicle_no: string | null;
  invoice_total: number | null;
  adjuster_id: bigint | null;
  adjuster_name: string | null;
  clerk_id: bigint | null;
  clerk_name: string | null;
  investigation_completed_at: Date | null;
  /** The assignment/received date V3 used for age and TAT. */
  assigned_at: Date | null;
};

export type LoadCasefileOptions = {
  where?: Prisma.CasefileWhereInput;
  includeAssignments?: boolean;
  includeInvestigation?: boolean;
};

const BASE_SELECT = {
  id: true,
  phase: true,
  work_state: true,
  branch_id: true,
  department_id: true,
  file_classification_id: true,
  insurer_id: true,
  received_at: true,
  insurer_assigned_at: true,
  created_at: true,
  closed_at: true,
  cancelled_at: true,
  invoiced_at: true,
  claim_no: true,
  vehicle_no: true,
  invoice_total: true,
  branch: { select: { code: true, name: true } },
  department: { select: { name: true } },
  file_classification: { select: { code: true } },
  insurer: { select: { name: true } },
} as const;

/** One casefile loader for every report, so labels, dates and the assignment choice cannot drift between them. */
export async function loadReportCasefiles(
  prisma: PrismaClient,
  auth: AuthContext,
  options: LoadCasefileOptions = {},
): Promise<ReportCasefile[]> {
  const select = {
    ...BASE_SELECT,
    ...(options.includeAssignments
      ? {
          assignments: {
            where: { role_type: { in: ['ADJUSTER', 'CLERK'] } },
            orderBy: [{ assigned_at: 'desc' as const }, { id: 'desc' as const }],
            select: {
              role_type: true,
              user_id: true,
              assigned_at: true,
              completed_at: true,
              ended_at: true,
            },
          },
        }
      : {}),
    ...(options.includeInvestigation
      ? {
          events: {
            where: { event_code: 'INVESTIGATION_COMPLETED' },
            orderBy: [{ occurred_at: 'desc' as const }, { id: 'desc' as const }],
            take: 1,
            select: { occurred_at: true },
          },
        }
      : {}),
  };

  const rows = await prisma.casefile.findMany({
    where: {
      tenant_id: auth.tenant_id,
      deleted_at: null,
      ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
      ...options.where,
    },
    select,
  });

  const assignmentRows = rows.flatMap((row) =>
    'assignments' in row && Array.isArray(row.assignments) ? row.assignments : [],
  );
  const userIds = [...new Set(assignmentRows.map((assignment) => assignment.user_id))];
  const users =
    userIds.length === 0
      ? []
      : await prisma.user.findMany({
          where: { id: { in: userIds }, tenant_id: auth.tenant_id },
          select: { id: true, username: true, full_name: true },
        });
  const names = new Map(users.map((user) => [String(user.id), user.username || user.full_name]));

  return rows.map((row) => {
    const assignments = 'assignments' in row && Array.isArray(row.assignments) ? row.assignments : [];
    const adjuster = assignments.find((assignment) => assignment.role_type === 'ADJUSTER') ?? null;
    const clerk = assignments.find((assignment) => assignment.role_type === 'CLERK') ?? null;
    const events = 'events' in row && Array.isArray(row.events) ? row.events : [];
    const assignedAt = row.received_at ?? row.insurer_assigned_at;
    return {
      id: row.id,
      phase: row.phase,
      work_state: row.work_state,
      legacy_stage: legacyStageFor(row.phase, row.work_state),
      branch_id: row.branch_id,
      branch_code: row.branch?.code ?? null,
      branch_name: row.branch?.name ?? null,
      department_id: row.department_id,
      department_name: row.department?.name ?? null,
      classification_id: row.file_classification_id,
      classification_code: row.file_classification?.code ?? null,
      insurer_id: row.insurer_id,
      insurer_name: row.insurer?.name ?? null,
      received_at: row.received_at,
      insurer_assigned_at: row.insurer_assigned_at,
      created_at: row.created_at,
      closed_at: row.closed_at,
      cancelled_at: row.cancelled_at,
      invoiced_at: row.invoiced_at,
      claim_no: row.claim_no,
      vehicle_no: row.vehicle_no,
      invoice_total: row.invoice_total === null ? null : Number(row.invoice_total),
      adjuster_id: adjuster?.user_id ?? null,
      adjuster_name: adjuster ? (names.get(String(adjuster.user_id)) ?? null) : null,
      clerk_id: clerk?.user_id ?? null,
      clerk_name: clerk ? (names.get(String(clerk.user_id)) ?? null) : null,
      investigation_completed_at: events[0]?.occurred_at ?? null,
      assigned_at: assignedAt,
    };
  });
}

export function daysBetween(start: Date | null, end: Date | null): number | null {
  if (!start || !end) return null;
  return Math.abs(Math.floor((end.getTime() - start.getTime()) / DAY_MS));
}

export function parseClassificationIds(value: string | undefined): bigint[] | null {
  if (!value) return null;
  const ids = value
    .split(',')
    .map((part) => Number(part.trim()))
    .filter((part) => Number.isSafeInteger(part) && part > 0)
    .map((part) => BigInt(part));
  return ids.length > 0 ? ids : null;
}

export function parseIdList(value: string | undefined): bigint[] | null {
  return parseClassificationIds(value);
}

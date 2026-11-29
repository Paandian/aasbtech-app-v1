import { AppError } from '../http/errors.js';
import { casefileWhere, resolveCasefileScope } from '../scope/casefile-scope.js';

import { buildClosedByData, buildClosedByWorkbook, closedByFileName, closedBySummaryRows } from './closed-by.js';
import {
  aggregateClosedFiles,
  buildClosedFilesWorkbook,
  closedFilesFileName,
  monthParts,
  type ClosedFilesData,
} from './closed-files.js';
import { buildComplianceTableData, buildComplianceTableWorkbook, complianceTableFileName } from './compliance-table.js';
import {
  buildOutstandingByAdjusterWorkbook,
  outstandingByAdjusterCriteria,
  outstandingByAdjusterFileName,
} from './outstanding-by-adjuster.js';
import {
  buildOutstandingMasterData,
  buildOutstandingMasterWorkbook,
  outstandingMasterFileName,
} from './outstanding-master.js';
import {
  aggregateOutstandingDays,
  aggregateOutstandingSummary,
  buildOutstandingDaysWorkbook,
  buildOutstandingSummaryWorkbook,
  outstandingDaysFileName,
  outstandingSummaryFileName,
  outstandingSummaryTotals,
} from './outstanding.js';
import {
  buildRatioCalculatorData,
  buildRatioCalculatorWorkbook,
  ratioCalculatorFileName,
  ratioCalculatorTotals,
} from './ratio-calculator.js';
import { ratioSubtitle } from './ratios.js';
import { aggregateRatio, buildRatioWorkbook, ratioFileName, ratioTotal } from './ratios.js';
import { buildReceivedData, buildReceivedWorkbook, receivedFileName } from './received.js';
import {
  businessDate as businessDateValue,
  dateText as dateTextValue,
  loadReportCasefiles,
  monthRange,
  parseClassificationIds,
  parseIdList,
  tatRules,
  todayKualaLumpur,
} from './shared.js';

import type { AuthContext } from '../auth/context.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type { ClosedByData } from './closed-by.js';
import type { ComplianceTableData } from './compliance-table.js';
import type { OutstandingMasterData } from './outstanding-master.js';
import type { OutstandingDaysData, OutstandingSummaryData } from './outstanding.js';
import type { RatioCalculatorData } from './ratio-calculator.js';
import type { RatioData } from './ratios.js';
import type { ReceivedData } from './received.js';
import type { ReportCatalogue, ReportCatalogueItem, ReportCode, ReportQuery, ReportResult } from '@aasb/contracts';

const IMPLEMENTED: readonly ReportCode[] = [
  'closed-files',
  'ratio-insurer-dept',
  'ratio-branch',
  'outstanding-insurer',
  'outstanding-branch',
  'outstanding-days-insurer',
  'outstanding-days-branch',
  'ratio-calculator-insurer',
  'compliance-table',
  'outstanding-master',
  'closed-by-adjuster-date',
  'closed-by-adjuster-month',
  'closed-by-clerk-date',
  'closed-by-clerk-month',
  'outstanding-by-adjuster-date',
  'received-days-insurer',
  'received-month-insurer',
];

const CATALOGUE: readonly ReportCatalogueItem[] = [
  {
    code: 'closed-files',
    title: '1. Closed Files by Department',
    group: 'Closure and TAT',
    definition:
      'Closed files whose closure date falls in the selected month, grouped by branch. Age is the closure date minus the assignment date; cancelled files are excluded.',
    formats: ['xlsx'],
  },
  {
    code: 'ratio-insurer-dept',
    title: '2. Compliance Ratio (By Insurer)',
    group: 'Closure and TAT',
    definition:
      'TAT compliance ratio for closed files in the month: a file complies when closure minus assignment is within its insurer + classification TAT. A missing TAT rule is treated as compliant, matching V3.',
    formats: ['xlsx'],
  },
  {
    code: 'ratio-branch',
    title: '3. Compliance Ratio (By Branch)',
    group: 'Closure and TAT',
    definition:
      'The same TAT compliance ratio grouped by branch and then department/classification. Files with no insurer are skipped, matching V3.',
    formats: ['xlsx'],
  },
  {
    code: 'outstanding-insurer',
    title: '4. Outstanding Assignment (By Insurer)',
    group: 'Outstanding files',
    definition:
      'Open files as at the end of the selected month, grouped by insurer. Within TAT means the age is at or below the insurer + classification maximum; a missing rule is treated as within TAT, matching V3.',
    formats: ['xlsx'],
  },
  {
    code: 'outstanding-branch',
    title: '5. Outstanding Assignment (By Branch)',
    group: 'Outstanding files',
    definition:
      'The same open-file TAT summary grouped by branch. Only files assigned on or before the month end count.',
    formats: ['xlsx'],
  },
  {
    code: 'outstanding-days-insurer',
    title: '6. Outstanding Assignment by Days (Insurer)',
    group: 'Outstanding files',
    definition:
      'Open files as at the selected date, bucketed by age (below 30, 30–44, 45–59, 60–89 and 90+ days) and grouped by insurer.',
    formats: ['xlsx'],
  },
  {
    code: 'outstanding-days-branch',
    title: '7. Outstanding Assignment by Days (Branch)',
    group: 'Outstanding files',
    definition:
      'Open files assigned inside the selected date range, bucketed by age at the range end and grouped by branch.',
    formats: ['xlsx'],
  },
  {
    code: 'ratio-calculator-insurer',
    title: '8. Ratio Calculator by Closed Files (Insurer)',
    group: 'Closure and TAT',
    definition:
      'One worksheet per insurer for closed files in the month, with every file, its assignment/closure dates, age and TAT result. A missing TAT rule is treated as compliant, matching V3.',
    formats: ['xlsx'],
  },
  {
    code: 'compliance-table',
    title: '9. Compliance Table',
    group: 'Closure and TAT',
    definition:
      'A branch-by-branch compliance matrix for one insurer and month. The V3 screen sent a 30-day fallback for files without an exact TAT rule; this report keeps that fallback.',
    formats: ['xlsx'],
  },
  {
    code: 'outstanding-master',
    title: '10. Outstanding Master List',
    group: 'Outstanding files',
    definition:
      'Every open file as at the selected date, with branch, AA reference, status, adjuster, insurer, age, TAT and due date. This is the export-only V3 master list.',
    formats: ['xlsx'],
  },
  {
    code: 'closed-by-adjuster-date',
    title: '11. Closed by Adjuster (By Date)',
    group: 'Adjuster and clerk',
    definition:
      'Assignments whose investigation completion date falls in the selected date range, for one branch/adjuster. The export is the V3 per-file closed-by-adjuster sheet.',
    formats: ['xlsx'],
  },
  {
    code: 'closed-by-adjuster-month',
    title: '12. Closed by Adjuster (By Month)',
    group: 'Adjuster and clerk',
    definition:
      'The same closed-by-adjuster export for a calendar month, measured by the investigation completion date.',
    formats: ['xlsx'],
  },
  {
    code: 'closed-by-clerk-date',
    title: '13. Closed by Clerk (By Date)',
    group: 'Adjuster and clerk',
    definition:
      'Assignments whose final/invoice date falls in the selected date range, for one clerk. The export is the V3 per-file closed-by-clerk sheet.',
    formats: ['xlsx'],
  },
  {
    code: 'closed-by-clerk-month',
    title: '14. Closed by Clerk (By Month)',
    group: 'Adjuster and clerk',
    definition: 'The same closed-by-clerk export for a calendar month, measured by the final/invoice date.',
    formats: ['xlsx'],
  },
  {
    code: 'outstanding-by-adjuster-date',
    title: '15. Outstanding By Adjuster (By Date)',
    group: 'Adjuster and clerk',
    definition:
      'Open files per insurer as at the selected date, optionally for one adjuster, department and classification. The export keeps the V3 Outstanding_Insurer_<date>.xlsx name.',
    formats: ['xlsx'],
  },
  {
    code: 'received-days-insurer',
    title: '16. Received by Days (Insurer)',
    group: 'Received files',
    definition:
      'Files received/assigned inside the selected date range, grouped by insurer with department/classification detail. V3 uses the same received-month builder and export for this screen.',
    formats: ['xlsx'],
  },
  {
    code: 'received-month-insurer',
    title: '17. Received by Month (Insurer)',
    group: 'Received files',
    definition:
      'Files received/assigned in the selected invoice month, grouped by insurer with department/classification detail.',
    formats: ['xlsx'],
  },
];

export type ReportExport = { buffer: Buffer; filename: string };

export type ReportService = {
  catalogue(): ReportCatalogue;
  run(auth: AuthContext, code: ReportCode, query: ReportQuery): Promise<ReportResult>;
  exportXlsx(auth: AuthContext, code: ReportCode, query: ReportQuery): Promise<ReportExport>;
};

function currentMonthKualaLumpur(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  return `${year}-${month}`;
}

function monthBounds(month: string): { start: Date; endExclusive: Date } {
  const { year, monthNumber } = monthParts(month);
  return {
    start: new Date(Date.UTC(year, monthNumber - 1, 1)),
    endExclusive: new Date(Date.UTC(year, monthNumber, 1)),
  };
}

function reportTitle(data: ClosedFilesData): string {
  return `${data.meta.departmentName} CLOSED FILES - ${monthParts(data.meta.month).label}`;
}

function reportResult(data: ClosedFilesData): ReportResult {
  return {
    code: 'closed-files',
    title: reportTitle(data),
    subtitle: `Closed files by branch · ${data.meta.classificationName}`,
    definition: CATALOGUE[0]?.definition ?? '',
    generated_at: new Date().toISOString(),
    columns: [
      { key: 'branch', label: 'Branch', align: 'left' },
      { key: 'below30', label: 'Below 30 days', align: 'right' },
      { key: 'above30', label: 'Above 30 days', align: 'right' },
      { key: 'above45', label: 'Above 45 days', align: 'right' },
      { key: 'above60', label: 'Above 60 days', align: 'right' },
      { key: 'above90', label: 'Above 90 days', align: 'right' },
      { key: 'total', label: 'Total', align: 'right', emphasis: true },
    ],
    rows: data.rows.map((row) => ({
      branch: row.branch,
      below30: row.below30,
      above30: row.above30,
      above45: row.above45,
      above60: row.above60,
      above90: row.above90,
      total: row.total,
    })),
    totals: {
      branch: 'Total',
      below30: data.totals.below30,
      above30: data.totals.above30,
      above45: data.totals.above45,
      above60: data.totals.above60,
      above90: data.totals.above90,
      total: data.totals.total,
    },
    total_label: 'Total',
    grand_total: data.totals.total,
    meta: {
      row_count: data.rows.length,
      notes: [`Department: ${data.meta.departmentName}`, `Classification: ${data.meta.classificationName}`],
    },
  };
}

export function createReportService(prisma: PrismaClient): ReportService {
  function assignedFilter(from: Date | null, to: Date | null): Prisma.CasefileWhereInput {
    if (from === null && to === null) return {};
    const bound = {
      ...(from === null ? {} : { gte: from }),
      ...(to === null ? {} : { lte: to }),
    };
    return {
      OR: [{ received_at: bound }, { received_at: null, insurer_assigned_at: bound }],
    };
  }

  function outstandingSummaryResult(
    code: 'outstanding-insurer' | 'outstanding-branch',
    data: OutstandingSummaryData,
  ): ReportResult {
    const totals = outstandingSummaryTotals(data);
    return {
      code,
      title:
        code === 'outstanding-branch' ? 'Outstanding Assignment (By Branch)' : 'Outstanding Assignment (By Insurer)',
      subtitle: `Open files as at the end of ${data.month}; breach percentage is TAT breaches divided by total open files.`,
      definition: CATALOGUE.find((item) => item.code === code)?.definition ?? '',
      generated_at: data.generatedAt.toISOString(),
      columns: [
        { key: 'label', label: code === 'outstanding-branch' ? 'Branch' : 'Insurer', align: 'left' },
        { key: 'withinTat', label: 'Within TAT', align: 'right' },
        { key: 'breachedTat', label: 'TAT breach', align: 'right' },
        { key: 'total', label: 'Total', align: 'right' },
        { key: 'percent', label: 'Breach %', align: 'right', emphasis: true },
      ],
      rows: data.rows.map((row) => ({
        label: row.label,
        withinTat: row.withinTat,
        breachedTat: row.breachedTat,
        total: row.total,
        percent: row.percent,
      })),
      totals: {
        label: 'TOTAL',
        withinTat: totals.withinTat,
        breachedTat: totals.breachedTat,
        total: totals.total,
        percent: totals.percent,
      },
      total_label: 'TOTAL',
      grand_total: totals.total,
      meta: { row_count: data.rows.length },
    };
  }

  function outstandingDaysResult(
    code: 'outstanding-days-insurer' | 'outstanding-days-branch',
    data: OutstandingDaysData,
  ): ReportResult {
    return {
      code,
      title:
        code === 'outstanding-days-branch'
          ? 'Outstanding Assignment by Days (Branch)'
          : 'Outstanding Assignment by Days (Insurer)',
      subtitle: `Open files as at ${dateTextValue(data.asOf)}, bucketed by age from assignment.`,
      definition: CATALOGUE.find((item) => item.code === code)?.definition ?? '',
      generated_at: new Date().toISOString(),
      columns: [
        { key: 'label', label: code === 'outstanding-days-branch' ? 'Branch' : 'Insurer', align: 'left' },
        { key: 'below30', label: 'Below 30 days', align: 'right' },
        { key: 'above30', label: 'Above 30 days', align: 'right' },
        { key: 'above45', label: 'Above 45 days', align: 'right' },
        { key: 'above60', label: 'Above 60 days', align: 'right' },
        { key: 'above90', label: 'Above 90 days', align: 'right' },
        { key: 'total', label: 'Total', align: 'right', emphasis: true },
      ],
      rows: data.rows.map((row) => ({
        label: row.label,
        below30: row.below30,
        above30: row.above30,
        above45: row.above45,
        above60: row.above60,
        above90: row.above90,
        total: row.total,
      })),
      totals: {
        label: 'TOTAL',
        below30: data.totals.below30,
        above30: data.totals.above30,
        above45: data.totals.above45,
        above60: data.totals.above60,
        above90: data.totals.above90,
        total: data.totals.total,
      },
      total_label: 'TOTAL',
      grand_total: data.totals.total,
      meta: { row_count: data.rows.length },
    };
  }

  async function outstandingSummaryData(
    auth: AuthContext,
    query: ReportQuery,
    dimension: 'insurer' | 'branch',
  ): Promise<OutstandingSummaryData> {
    const month = query.month ?? currentMonthKualaLumpur();
    const { endOfMonth } = monthRange(month);
    const classificationIds =
      parseClassificationIds(query.classification_ids) ??
      (query.classification_id === undefined ? null : [BigInt(query.classification_id)]);
    const files = await loadReportCasefiles(prisma, auth, {
      where: {
        phase: { not: 'CLOSED' },
        cancelled_at: null,
        ...assignedFilter(null, endOfMonth),
        ...(query.department_id === undefined ? {} : { department_id: BigInt(query.department_id) }),
        ...(classificationIds === null ? {} : { file_classification_id: { in: classificationIds } }),
      },
    });
    return aggregateOutstandingSummary(files, dimension, await tatRules(prisma, auth.tenant_id), endOfMonth, month);
  }

  async function outstandingDaysData(
    auth: AuthContext,
    query: ReportQuery,
    dimension: 'insurer' | 'branch',
  ): Promise<{ data: OutstandingDaysData; month: string | null }> {
    const month =
      query.month ?? (query.date_to !== undefined || query.as_of !== undefined ? null : currentMonthKualaLumpur());
    const range =
      query.date_from && query.date_to
        ? { start: businessDateValue(query.date_from), end: businessDateValue(query.date_to) }
        : month === null
          ? null
          : { start: monthRange(month).start, end: monthRange(month).endOfMonth };
    const asOf = query.as_of ? businessDateValue(query.as_of) : (range?.end ?? businessDateValue(todayKualaLumpur()));
    const classificationIds =
      parseClassificationIds(query.classification_ids) ??
      (query.classification_id === undefined ? null : [BigInt(query.classification_id)]);

    const files = await loadReportCasefiles(prisma, auth, {
      where: {
        phase: { not: 'CLOSED' },
        cancelled_at: null,
        ...assignedFilter(range?.start ?? null, asOf),
        ...(query.department_id === undefined ? {} : { department_id: BigInt(query.department_id) }),
        ...(classificationIds === null ? {} : { file_classification_id: { in: classificationIds } }),
      },
    });
    return { data: aggregateOutstandingDays(files, dimension, asOf, range), month };
  }

  function ratioResult(code: 'ratio-insurer-dept' | 'ratio-branch', data: RatioData): ReportResult {
    const totals = ratioTotal(data);
    return {
      code,
      title: code === 'ratio-branch' ? 'Compliance Ratio (By Branch)' : 'Compliance Ratio (By Insurer)',
      subtitle: ratioSubtitle(data),
      definition: CATALOGUE.find((item) => item.code === code)?.definition ?? '',
      generated_at: new Date().toISOString(),
      columns: [
        { key: 'name', label: code === 'ratio-branch' ? 'Branch' : 'Insurer', align: 'left' },
        { key: 'complied', label: 'Complied', align: 'right' },
        { key: 'notComplied', label: 'Not complied', align: 'right' },
        { key: 'total', label: 'Total', align: 'right' },
        { key: 'percent', label: 'Complied (%)', align: 'right', emphasis: true },
      ],
      rows: data.rows.map((row) => ({
        name: row.label,
        complied: row.complied,
        notComplied: row.notComplied,
        total: row.total,
        percent: row.percent,
      })),
      totals: {
        name: 'TOTAL',
        complied: totals.complied,
        notComplied: totals.notComplied,
        total: totals.total,
        percent: totals.percent,
      },
      total_label: 'TOTAL',
      grand_total: totals.total,
      meta: { row_count: data.rows.length },
    };
  }

  async function ratioData(auth: AuthContext, query: ReportQuery, dimension: 'insurer' | 'branch'): Promise<RatioData> {
    if (dimension === 'branch' && query.department_id === undefined) {
      throw AppError.businessRule('Choose a department for this report.');
    }
    const month = query.month ?? currentMonthKualaLumpur();
    const { start, endExclusive } = monthRange(month);
    const classificationIds =
      parseClassificationIds(query.classification_ids) ??
      (query.classification_id === undefined ? null : [BigInt(query.classification_id)]);

    const files = await loadReportCasefiles(prisma, auth, {
      where: {
        cancelled_at: null,
        closed_at: { gte: start, lt: endExclusive },
        ...(query.department_id === undefined ? {} : { department_id: BigInt(query.department_id) }),
        ...(classificationIds === null ? {} : { file_classification_id: { in: classificationIds } }),
      },
    });
    return aggregateRatio(files, dimension, await tatRules(prisma, auth.tenant_id), month);
  }

  async function closedFiles(auth: AuthContext, query: ReportQuery): Promise<ClosedFilesData> {
    const month = query.month ?? currentMonthKualaLumpur();
    const { start, endExclusive } = monthBounds(month);

    const [department, classification] = await Promise.all([
      query.department_id === undefined
        ? Promise.resolve(null)
        : prisma.department.findFirst({
            where: { id: BigInt(query.department_id), tenant_id: auth.tenant_id, deleted_at: null },
            select: { name: true },
          }),
      query.classification_id === undefined
        ? Promise.resolve(null)
        : prisma.fileClassification.findFirst({
            where: {
              id: BigInt(query.classification_id),
              ...(query.department_id === undefined ? {} : { department_id: BigInt(query.department_id) }),
            },
            select: { code: true },
          }),
    ]);

    const files = await prisma.casefile.findMany({
      where: {
        tenant_id: auth.tenant_id,
        deleted_at: null,
        cancelled_at: null,
        closed_at: { gte: start, lt: endExclusive },
        ...(query.department_id === undefined ? {} : { department_id: BigInt(query.department_id) }),
        ...(query.classification_id === undefined ? {} : { file_classification_id: BigInt(query.classification_id) }),
        ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
      },
      select: {
        received_at: true,
        insurer_assigned_at: true,
        closed_at: true,
        branch: { select: { name: true } },
      },
    });

    return aggregateClosedFiles(
      files.map((file) => ({
        branch_name: file.branch?.name ?? null,
        received_at: file.received_at,
        insurer_assigned_at: file.insurer_assigned_at,
        closed_at: file.closed_at,
      })),
      {
        month,
        departmentName: department?.name ?? 'DEPARTMENT',
        classificationName: classification?.code ?? 'All Classifications',
      },
    );
  }

  function ratioCalculatorResult(data: RatioCalculatorData): ReportResult {
    const totals = ratioCalculatorTotals(data);
    return {
      code: 'ratio-calculator-insurer',
      title: 'Ratio Calculator by Closed Files (Insurer)',
      subtitle: `Closed files in ${data.month}; one Excel worksheet per insurer.`,
      definition: CATALOGUE.find((item) => item.code === 'ratio-calculator-insurer')?.definition ?? '',
      generated_at: new Date().toISOString(),
      columns: [
        { key: 'name', label: 'Insurer', align: 'left' },
        { key: 'complied', label: 'Within TAT', align: 'right' },
        { key: 'breached', label: 'TAT breach', align: 'right' },
        { key: 'total', label: 'Total', align: 'right' },
        { key: 'percent', label: 'Breach %', align: 'right', emphasis: true },
      ],
      rows: data.insurers.map((insurer) => ({
        name: insurer.name,
        complied: insurer.complied,
        breached: insurer.breached,
        total: insurer.total,
        percent: insurer.total > 0 ? ((insurer.breached / insurer.total) * 100).toFixed(2) : '0.00',
      })),
      totals: {
        name: 'TOTAL',
        complied: totals.complied,
        breached: totals.breached,
        total: totals.total,
        percent: totals.percent,
      },
      total_label: 'TOTAL',
      grand_total: totals.total,
      meta: { row_count: data.insurers.length, notes: [`${data.insurers.length} insurer worksheet(s)`] },
    };
  }

  function complianceTableResult(data: ComplianceTableData): ReportResult {
    return {
      code: 'compliance-table',
      title: 'Full Assignment Compliance Ratio Table',
      subtitle: `${data.insurerName} · ${data.departmentName}${data.className ? ` · ${data.className}` : ''}`,
      definition: CATALOGUE.find((item) => item.code === 'compliance-table')?.definition ?? '',
      generated_at: new Date().toISOString(),
      columns: [
        { key: 'branch', label: 'Branch', align: 'left' },
        { key: 'complied', label: 'Complied', align: 'right' },
        { key: 'notComplied', label: 'Not complied', align: 'right' },
        { key: 'total', label: 'Total', align: 'right' },
        { key: 'percent', label: 'Complied %', align: 'right', emphasis: true },
      ],
      rows: data.branches.map((branch) => ({
        branch: branch.code,
        complied: branch.complied,
        notComplied: branch.notComplied,
        total: branch.total,
        percent: branch.percent,
      })),
      totals: {
        branch: 'TOTAL',
        complied: data.totalComplied,
        notComplied: data.totalNotComplied,
        total: data.totalFiles,
        percent: data.overallPercent,
      },
      total_label: 'TOTAL',
      grand_total: data.totalFiles,
      meta: { row_count: data.branches.length, notes: [data.tatLabel] },
    };
  }

  function outstandingMasterResult(data: OutstandingMasterData): ReportResult {
    return {
      code: 'outstanding-master',
      title: 'Outstanding Master List',
      subtitle: `${data.rows.length} open files as at ${dateTextValue(data.asOf)} · ${data.totalOverdue} overdue`,
      definition: CATALOGUE.find((item) => item.code === 'outstanding-master')?.definition ?? '',
      generated_at: new Date().toISOString(),
      columns: [
        { key: 'no', label: 'No.', align: 'right' },
        { key: 'vehicleNo', label: 'Vehicle', align: 'left' },
        { key: 'assigned', label: 'Assigned', align: 'center' },
        { key: 'aging', label: 'Aging', align: 'right' },
        { key: 'branch', label: 'Branch', align: 'left' },
        { key: 'reference', label: 'AA ref', align: 'left' },
        { key: 'type', label: 'Type', align: 'left' },
        { key: 'status', label: 'Status', align: 'left' },
        { key: 'adjuster', label: 'Adjuster', align: 'left' },
        { key: 'insurer', label: 'Insurer', align: 'left' },
        { key: 'claimNo', label: 'Insurer ref', align: 'left' },
        { key: 'tat', label: 'TAT', align: 'right' },
        { key: 'dueDate', label: 'Due date', align: 'center' },
      ],
      rows: data.rows.map((row) => ({
        no: row.no,
        vehicleNo: row.vehicleNo,
        assigned: row.assigned,
        aging: row.aging,
        branch: row.branch,
        reference: row.reference,
        type: row.type,
        status: row.status,
        adjuster: row.adjuster,
        insurer: row.insurer,
        claimNo: row.claimNo,
        tat: row.tat,
        dueDate: row.dueDate,
      })),
      totals: null,
      total_label: null,
      grand_total: data.rows.length,
      meta: {
        row_count: data.rows.length,
        notes: [
          `Top insurers: ${data.topInsurers.join(', ') || '—'}`,
          `Top adjusters: ${data.topAdjusters.join(', ') || '—'}`,
        ],
      },
    };
  }

  async function ratioCalculatorData(auth: AuthContext, query: ReportQuery): Promise<RatioCalculatorData> {
    const month = query.month ?? currentMonthKualaLumpur();
    const { start, endExclusive } = monthRange(month);
    const insurerIds =
      parseIdList(query.insurer_ids) ?? (query.insurer_id === undefined ? null : [BigInt(query.insurer_id)]);
    if (insurerIds === null) throw AppError.businessRule('Choose at least one insurer for this report.');
    const classificationIds =
      parseClassificationIds(query.classification_ids) ??
      (query.classification_id === undefined ? null : [BigInt(query.classification_id)]);

    const files = await loadReportCasefiles(prisma, auth, {
      where: {
        cancelled_at: null,
        closed_at: { gte: start, lt: endExclusive },
        insurer_id: { in: insurerIds },
        ...(query.department_id === undefined ? {} : { department_id: BigInt(query.department_id) }),
        ...(classificationIds === null ? {} : { file_classification_id: { in: classificationIds } }),
      },
    });
    return buildRatioCalculatorData(files, await tatRules(prisma, auth.tenant_id), month);
  }

  async function complianceTableData(auth: AuthContext, query: ReportQuery): Promise<ComplianceTableData> {
    if (query.insurer_id === undefined) throw AppError.businessRule('Choose an insurer for this report.');
    if (query.department_id === undefined) throw AppError.businessRule('Choose a department for this report.');
    const month = query.month ?? currentMonthKualaLumpur();
    const { start, endExclusive } = monthRange(month);
    const [insurer, department, classification, branches] = await Promise.all([
      prisma.insurer.findFirst({
        where: { id: BigInt(query.insurer_id), tenant_id: auth.tenant_id, deleted_at: null },
        select: { name: true },
      }),
      prisma.department.findFirst({
        where: { id: BigInt(query.department_id), tenant_id: auth.tenant_id, deleted_at: null },
        select: { name: true },
      }),
      query.classification_id === undefined
        ? Promise.resolve(null)
        : prisma.fileClassification.findUnique({
            where: { id: BigInt(query.classification_id) },
            select: { code: true },
          }),
      prisma.branch.findMany({
        where: { tenant_id: auth.tenant_id, deleted_at: null },
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true },
      }),
    ]);
    const files = await loadReportCasefiles(prisma, auth, {
      where: {
        cancelled_at: null,
        closed_at: { gte: start, lt: endExclusive },
        insurer_id: BigInt(query.insurer_id),
        department_id: BigInt(query.department_id),
        ...(query.classification_id === undefined ? {} : { file_classification_id: BigInt(query.classification_id) }),
      },
    });
    return buildComplianceTableData(files, await tatRules(prisma, auth.tenant_id), {
      month,
      insurerName: insurer?.name ?? 'INSURER',
      departmentName: department?.name ?? 'DEPARTMENT',
      className: classification?.code ?? null,
      branches,
    });
  }

  async function outstandingMasterData(auth: AuthContext, query: ReportQuery): Promise<OutstandingMasterData> {
    const asOf = query.as_of
      ? businessDateValue(query.as_of)
      : query.date_to
        ? businessDateValue(query.date_to)
        : businessDateValue(todayKualaLumpur());
    const classificationIds =
      parseClassificationIds(query.classification_ids) ??
      (query.classification_id === undefined ? null : [BigInt(query.classification_id)]);
    const files = await loadReportCasefiles(prisma, auth, {
      where: {
        phase: { not: 'CLOSED' },
        cancelled_at: null,
        ...assignedFilter(null, asOf),
        ...(query.department_id === undefined ? {} : { department_id: BigInt(query.department_id) }),
        ...(classificationIds === null ? {} : { file_classification_id: { in: classificationIds } }),
      },
      includeAssignments: true,
    });
    return buildOutstandingMasterData(files, await tatRules(prisma, auth.tenant_id), asOf);
  }

  function outstandingByAdjusterResult(data: OutstandingSummaryData, criteria: string, asOf: Date): ReportResult {
    const totals = outstandingSummaryTotals(data);
    return {
      code: 'outstanding-by-adjuster-date',
      title: 'Outstanding By Adjuster (By Date)',
      subtitle: criteria,
      definition: CATALOGUE.find((item) => item.code === 'outstanding-by-adjuster-date')?.definition ?? '',
      generated_at: new Date().toISOString(),
      columns: [
        { key: 'label', label: 'Insurer', align: 'left' },
        { key: 'withinTat', label: 'Within TAT', align: 'right' },
        { key: 'breachedTat', label: 'TAT breach', align: 'right' },
        { key: 'total', label: 'Total', align: 'right' },
        { key: 'percent', label: 'Breach %', align: 'right', emphasis: true },
      ],
      rows: data.rows.map((row) => ({
        label: row.label,
        withinTat: row.withinTat,
        breachedTat: row.breachedTat,
        total: row.total,
        percent: row.percent,
      })),
      totals: {
        label: 'TOTAL',
        withinTat: totals.withinTat,
        breachedTat: totals.breachedTat,
        total: totals.total,
        percent: totals.percent,
      },
      total_label: 'TOTAL',
      grand_total: totals.total,
      meta: { row_count: data.rows.length, notes: [`As at ${dateTextValue(asOf)}`] },
    };
  }

  function closedByResult(
    code: 'closed-by-adjuster-date' | 'closed-by-adjuster-month' | 'closed-by-clerk-date' | 'closed-by-clerk-month',
    data: ClosedByData,
  ): ReportResult {
    const rows = closedBySummaryRows(data);
    return {
      code,
      title:
        data.kind === 'adjuster'
          ? code.endsWith('month')
            ? 'Closed Assignments by Adjuster (By Month)'
            : 'Closed Assignments by Adjuster (By Date)'
          : code.endsWith('month')
            ? 'Closed Assignments by Clerk (By Month)'
            : 'Closed Assignments by Clerk (By Date)',
      subtitle: `${data.periodLabel} · ${data.rows.length} files`,
      definition: CATALOGUE.find((item) => item.code === code)?.definition ?? '',
      generated_at: new Date().toISOString(),
      columns: [
        { key: 'dimension', label: 'Breakdown', align: 'left' },
        { key: 'value', label: 'Value', align: 'left' },
        { key: 'files', label: 'Files', align: 'right', emphasis: true },
      ],
      rows: rows.map((row) => ({ dimension: row.dimension, value: row.value, files: row.files })),
      totals: { dimension: 'TOTAL', value: '', files: data.rows.length },
      total_label: 'TOTAL',
      grand_total: data.rows.length,
      meta: { row_count: rows.length },
    };
  }

  function receivedResult(code: 'received-days-insurer' | 'received-month-insurer', data: ReceivedData): ReportResult {
    const rows: Array<{ label: string; total: number }> = [];
    for (const group of data.groups) {
      rows.push({ label: group.code, total: group.total });
      for (const detail of group.details) rows.push({ label: `    ${detail.label}`, total: detail.total });
    }
    return {
      code,
      title:
        code === 'received-days-insurer'
          ? 'Received Assignments by Insurer (Days)'
          : 'Received Assignments by Insurer (Month)',
      subtitle: data.range
        ? `${dateTextValue(data.range.start)} to ${dateTextValue(data.range.end)} · ${data.total} files`
        : `${data.month ?? ''} · ${data.total} files`,
      definition: CATALOGUE.find((item) => item.code === code)?.definition ?? '',
      generated_at: data.generatedAt.toISOString(),
      columns: [
        { key: 'label', label: 'Insurer / detail', align: 'left' },
        { key: 'total', label: 'Total', align: 'right', emphasis: true },
      ],
      rows,
      totals: { label: 'TOTAL', total: data.total },
      total_label: 'TOTAL',
      grand_total: data.total,
      meta: { row_count: rows.length },
    };
  }

  async function closedByData(
    auth: AuthContext,
    query: ReportQuery,
    kind: 'adjuster' | 'clerk',
  ): Promise<ClosedByData> {
    const month = query.month ?? null;
    let range: { start: Date; end: Date };
    let periodLabel: string;
    if (month !== null) {
      range = { start: monthRange(month).start, end: monthRange(month).endOfMonth };
      periodLabel = `Month: ${month}`;
    } else if (query.date_from && query.date_to) {
      range = { start: businessDateValue(query.date_from), end: businessDateValue(query.date_to) };
      periodLabel = `Period: ${query.date_from} to ${query.date_to}`;
    } else {
      const current = currentMonthKualaLumpur();
      range = { start: monthRange(current).start, end: monthRange(current).endOfMonth };
      periodLabel = `Month: ${current}`;
    }

    const where: Prisma.CasefileWhereInput = {
      ...(query.branch_id === undefined ? {} : { branch_id: BigInt(query.branch_id) }),
      ...(kind === 'adjuster'
        ? {
            events: {
              some: {
                event_code: 'INVESTIGATION_COMPLETED',
                occurred_at: { gte: range.start, lte: range.end },
              },
            },
          }
        : { invoiced_at: { gte: range.start, lte: range.end } }),
    };
    const files = await loadReportCasefiles(prisma, auth, {
      where,
      includeAssignments: true,
      includeInvestigation: true,
    });
    const personId = kind === 'adjuster' ? query.adjuster_id : query.clerk_id;
    const filtered = files.filter((file) =>
      personId === undefined
        ? true
        : kind === 'adjuster'
          ? file.adjuster_id === BigInt(personId)
          : file.clerk_id === BigInt(personId),
    );
    return buildClosedByData(filtered, kind, await tatRules(prisma, auth.tenant_id), periodLabel);
  }

  async function outstandingByAdjusterData(
    auth: AuthContext,
    query: ReportQuery,
  ): Promise<{ data: OutstandingSummaryData; criteria: string; asOf: Date }> {
    const asOf = query.as_of
      ? businessDateValue(query.as_of)
      : query.date_to
        ? businessDateValue(query.date_to)
        : businessDateValue(todayKualaLumpur());
    const classificationIds =
      parseClassificationIds(query.classification_ids) ??
      (query.classification_id === undefined ? null : [BigInt(query.classification_id)]);
    const files = await loadReportCasefiles(prisma, auth, {
      where: {
        phase: { not: 'CLOSED' },
        cancelled_at: null,
        ...assignedFilter(null, asOf),
        ...(query.department_id === undefined ? {} : { department_id: BigInt(query.department_id) }),
        ...(classificationIds === null ? {} : { file_classification_id: { in: classificationIds } }),
      },
      includeAssignments: true,
    });
    const adjusterId = query.adjuster_id;
    const filtered = adjusterId === undefined ? files : files.filter((file) => file.adjuster_id === BigInt(adjusterId));

    const [adjuster, department, classification] = await Promise.all([
      query.adjuster_id === undefined
        ? Promise.resolve(null)
        : prisma.user.findFirst({
            where: { id: BigInt(query.adjuster_id), tenant_id: auth.tenant_id },
            select: { username: true, full_name: true },
          }),
      query.department_id === undefined
        ? Promise.resolve(null)
        : prisma.department.findFirst({
            where: { id: BigInt(query.department_id), tenant_id: auth.tenant_id },
            select: { name: true },
          }),
      query.classification_id === undefined
        ? Promise.resolve(null)
        : prisma.fileClassification.findUnique({
            where: { id: BigInt(query.classification_id) },
            select: { code: true },
          }),
    ]);

    const data = aggregateOutstandingSummary(
      filtered,
      'insurer',
      await tatRules(prisma, auth.tenant_id),
      asOf,
      dateTextValue(asOf).split('/').reverse().join('-').slice(0, 7),
    );
    const criteria = outstandingByAdjusterCriteria({
      adjusterName: adjuster?.username ?? adjuster?.full_name ?? null,
      departmentName: department?.name ?? null,
      classificationName: classification?.code ?? null,
      asOf,
    });
    return { data, criteria, asOf };
  }

  async function receivedData(auth: AuthContext, query: ReportQuery, monthly: boolean): Promise<ReceivedData> {
    const month = query.month ?? (monthly ? currentMonthKualaLumpur() : null);
    const range =
      query.date_from && query.date_to
        ? { start: businessDateValue(query.date_from), end: businessDateValue(query.date_to) }
        : month === null
          ? null
          : { start: monthRange(month).start, end: monthRange(month).endOfMonth };
    if (range === null) throw AppError.businessRule('Choose a month or a date range.');
    const classificationIds =
      parseClassificationIds(query.classification_ids) ??
      (query.classification_id === undefined ? null : [BigInt(query.classification_id)]);
    const files = await loadReportCasefiles(prisma, auth, {
      where: {
        ...assignedFilter(range.start, range.end),
        ...(query.department_id === undefined ? {} : { department_id: BigInt(query.department_id) }),
        ...(classificationIds === null ? {} : { file_classification_id: { in: classificationIds } }),
      },
    });
    return buildReceivedData(files, range, month);
  }

  function ensureImplemented(code: ReportCode): void {
    if (!IMPLEMENTED.includes(code)) throw AppError.notFound('Report not found');
  }

  return {
    catalogue() {
      return { data: CATALOGUE.filter((item) => IMPLEMENTED.includes(item.code)) };
    },

    async run(auth, code, query) {
      ensureImplemented(code);
      switch (code) {
        case 'closed-files':
          return reportResult(await closedFiles(auth, query));
        case 'ratio-insurer-dept':
          return ratioResult(code, await ratioData(auth, query, 'insurer'));
        case 'ratio-branch':
          return ratioResult(code, await ratioData(auth, query, 'branch'));
        case 'outstanding-insurer':
          return outstandingSummaryResult(code, await outstandingSummaryData(auth, query, 'insurer'));
        case 'outstanding-branch':
          return outstandingSummaryResult(code, await outstandingSummaryData(auth, query, 'branch'));
        case 'outstanding-days-insurer':
          return outstandingDaysResult(code, (await outstandingDaysData(auth, query, 'insurer')).data);
        case 'outstanding-days-branch':
          return outstandingDaysResult(code, (await outstandingDaysData(auth, query, 'branch')).data);
        case 'ratio-calculator-insurer':
          return ratioCalculatorResult(await ratioCalculatorData(auth, query));
        case 'compliance-table':
          return complianceTableResult(await complianceTableData(auth, query));
        case 'outstanding-master':
          return outstandingMasterResult(await outstandingMasterData(auth, query));
        case 'closed-by-adjuster-date':
        case 'closed-by-adjuster-month':
          return closedByResult(code, await closedByData(auth, query, 'adjuster'));
        case 'closed-by-clerk-date':
        case 'closed-by-clerk-month':
          return closedByResult(code, await closedByData(auth, query, 'clerk'));
        case 'outstanding-by-adjuster-date': {
          const { data, criteria, asOf } = await outstandingByAdjusterData(auth, query);
          return outstandingByAdjusterResult(data, criteria, asOf);
        }
        case 'received-days-insurer':
          return receivedResult(code, await receivedData(auth, query, false));
        case 'received-month-insurer':
          return receivedResult(code, await receivedData(auth, query, true));
        default:
          throw AppError.notFound('Report not found');
      }
    },

    async exportXlsx(auth, code, query) {
      ensureImplemented(code);
      switch (code) {
        case 'closed-files': {
          const data = await closedFiles(auth, query);
          return { buffer: await buildClosedFilesWorkbook(data), filename: closedFilesFileName(data) };
        }
        case 'ratio-insurer-dept':
        case 'ratio-branch': {
          const data = await ratioData(auth, query, code === 'ratio-branch' ? 'branch' : 'insurer');
          return { buffer: await buildRatioWorkbook(data), filename: ratioFileName(data) };
        }
        case 'outstanding-insurer':
        case 'outstanding-branch': {
          const data = await outstandingSummaryData(auth, query, code === 'outstanding-branch' ? 'branch' : 'insurer');
          return {
            buffer: await buildOutstandingSummaryWorkbook(data),
            filename: outstandingSummaryFileName(data),
          };
        }
        case 'outstanding-days-insurer':
        case 'outstanding-days-branch': {
          const { data, month } = await outstandingDaysData(
            auth,
            query,
            code === 'outstanding-days-branch' ? 'branch' : 'insurer',
          );
          return {
            buffer: await buildOutstandingDaysWorkbook(data),
            filename: outstandingDaysFileName(data, month),
          };
        }
        case 'ratio-calculator-insurer': {
          const data = await ratioCalculatorData(auth, query);
          return { buffer: await buildRatioCalculatorWorkbook(data), filename: ratioCalculatorFileName(data) };
        }
        case 'compliance-table': {
          const data = await complianceTableData(auth, query);
          return { buffer: await buildComplianceTableWorkbook(data), filename: complianceTableFileName(data) };
        }
        case 'outstanding-master': {
          const data = await outstandingMasterData(auth, query);
          return { buffer: await buildOutstandingMasterWorkbook(data), filename: outstandingMasterFileName(data) };
        }
        case 'closed-by-adjuster-date':
        case 'closed-by-adjuster-month': {
          const data = await closedByData(auth, query, 'adjuster');
          return {
            buffer: await buildClosedByWorkbook(data),
            filename: closedByFileName(data, query.adjuster_id ?? null),
          };
        }
        case 'closed-by-clerk-date':
        case 'closed-by-clerk-month': {
          const data = await closedByData(auth, query, 'clerk');
          return {
            buffer: await buildClosedByWorkbook(data),
            filename: closedByFileName(data, query.clerk_id ?? null),
          };
        }
        case 'outstanding-by-adjuster-date': {
          const { data, criteria, asOf } = await outstandingByAdjusterData(auth, query);
          return {
            buffer: await buildOutstandingByAdjusterWorkbook(data, criteria, asOf),
            filename: outstandingByAdjusterFileName(asOf),
          };
        }
        case 'received-days-insurer':
        case 'received-month-insurer': {
          const data = await receivedData(auth, query, code === 'received-month-insurer');
          return { buffer: await buildReceivedWorkbook(data), filename: receivedFileName(data) };
        }
        default:
          throw AppError.notFound('Report not found');
      }
    },
  };
}

/** Exported for tests that only need the table shape without a database. */
export { monthBounds, reportResult };

export type { ClosedFilesData };

import { AppError } from '../http/errors.js';
import { casefileWhere, resolveCasefileScope } from '../scope/casefile-scope.js';

import {
  aggregateClosedFiles,
  buildClosedFilesWorkbook,
  closedFilesFileName,
  monthParts,
  type ClosedFilesData,
} from './closed-files.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { ReportCatalogue, ReportCatalogueItem, ReportCode, ReportQuery, ReportResult } from '@aasb/contracts';

const IMPLEMENTED: readonly ReportCode[] = ['closed-files'];

const CATALOGUE: readonly ReportCatalogueItem[] = [
  {
    code: 'closed-files',
    title: '1. Closed Files by Department',
    group: 'Closure and TAT',
    definition:
      'Closed files whose closure date falls in the selected month, grouped by branch. Age is the closure date minus the assignment date; cancelled files are excluded.',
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
        default:
          throw AppError.notFound('Report not found');
      }
    },
  };
}

/** Exported for tests that only need the table shape without a database. */
export { monthBounds, reportResult };

export type { ClosedFilesData };

import ExcelJS from 'exceljs';

import { dateText, daysBetween, exactTatMax, reportReference, stageText } from './shared.js';

import type { TatRule } from '../casefiles/tat.js';
import type { ReportCasefile } from './shared.js';

const THIN = { style: 'thin' as const };
const DAY_MS = 24 * 60 * 60 * 1000;

export type ClosedByKind = 'adjuster' | 'clerk';

export type ClosedByFileRow = {
  no: number;
  vehicleNo: string;
  assigned: string;
  aging: number;
  branch: string;
  reference: string;
  type: string;
  status: string;
  person: string;
  insurer: string;
  claimNo: string;
  department: string;
  classification: string;
  tat: number | '';
  closedDate: string;
  overdue: boolean;
};

export type ClosedByData = {
  kind: ClosedByKind;
  periodLabel: string;
  rows: ClosedByFileRow[];
};

export function closedByEffectiveDate(file: ReportCasefile, kind: ClosedByKind): Date | null {
  return kind === 'adjuster' ? file.investigation_completed_at : file.invoiced_at;
}

export function buildClosedByData(
  files: readonly ReportCasefile[],
  kind: ClosedByKind,
  rules: readonly TatRule[],
  periodLabel: string,
): ClosedByData {
  const sorted = [...files].sort(
    (left, right) =>
      (closedByEffectiveDate(left, kind)?.getTime() ?? 0) - (closedByEffectiveDate(right, kind)?.getTime() ?? 0),
  );
  const rows: ClosedByFileRow[] = sorted.map((file, index) => {
    const effective = closedByEffectiveDate(file, kind);
    const tatMax = exactTatMax(rules, file.insurer_id, file.classification_id, file.assigned_at);
    const hasTat = tatMax !== null;
    const dueDays = tatMax ?? 30;
    const dueDate = file.assigned_at ? new Date(file.assigned_at.getTime() + dueDays * DAY_MS) : null;
    const tatValue = dueDate && effective ? Math.ceil((dueDate.getTime() - effective.getTime()) / DAY_MS) : '';
    return {
      no: index + 1,
      vehicleNo: (file.vehicle_no ?? '').toUpperCase(),
      assigned: dateText(file.assigned_at),
      aging: daysBetween(file.assigned_at, effective) ?? 0,
      branch: file.branch_name ?? '',
      reference: reportReference({
        id: file.id,
        assignedAt: file.assigned_at,
        departmentName: file.department_name,
        classificationCode: file.classification_code,
        branchCode: file.branch_code,
      }),
      type: (file.classification_code ?? '').toUpperCase(),
      status: stageText(file.phase, file.work_state, file.legacy_stage),
      person: (kind === 'adjuster' ? file.adjuster_name : file.clerk_name) ?? '',
      insurer: file.insurer_name ?? '',
      claimNo: file.claim_no ?? '',
      department: file.department_name ?? '',
      classification: file.classification_code ?? '',
      tat: tatValue,
      closedDate: dateText(effective),
      overdue: hasTat && typeof tatValue === 'number' && tatValue < 0,
    };
  });
  return { kind, periodLabel, rows };
}

export function closedByFileName(data: ClosedByData, personId: number | null): string {
  const token = data.periodLabel
    .replace(/^Month: /, '')
    .replace(/^Period: /, '')
    .replaceAll(' ', '_')
    .replaceAll(':', '');
  return `${data.kind === 'adjuster' ? 'ClosedByAdjuster' : 'ClosedByClerk'}_${personId ?? 'all'}_${token}.xlsx`;
}

export async function buildClosedByWorkbook(data: ClosedByData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(data.kind === 'adjuster' ? 'Closed By Adjuster' : 'Closed By Clerk');

  sheet.addRow([
    `${data.kind === 'adjuster' ? 'ASSIGNMENTS CLOSED BY ADJUSTER' : 'ASSIGNMENTS CLOSED BY CLERK'}    |    ${data.periodLabel}    |    Total Closed Files: ${String(
      data.rows.length,
    )}`,
  ]);
  sheet.mergeCells('A1:N1');
  sheet.getRow(1).height = 28;
  sheet.getCell('A1').font = { name: 'Calibri', size: 16, bold: true };
  sheet.getCell('A1').alignment = { vertical: 'middle', horizontal: 'left' };

  const headerRow = sheet.addRow([
    'NO',
    'VEHICLENO',
    'ASGDATE',
    'AGING',
    'BRANCH',
    'AA REF',
    'TYPE',
    'STATUS',
    data.kind === 'adjuster' ? 'ADJUSTER' : 'CLERK',
    'INSURER',
    'INSURER REF',
    'TAT',
    'CLOSED DATE',
    'REMARKS',
  ]);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF76933C' } };
    cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
    cell.value = String(cell.value).toUpperCase();
  });

  for (const row of data.rows) {
    const dataRow = sheet.addRow([
      row.no,
      row.vehicleNo,
      row.assigned,
      row.aging,
      row.branch,
      row.reference,
      row.type,
      row.status,
      row.person,
      row.insurer,
      row.claimNo,
      row.tat,
      row.closedDate,
      '',
    ]);
    dataRow.height = 18;
    for (let column = 1; column <= 14; column += 1) {
      const cell = dataRow.getCell(column);
      cell.font = { name: 'Calibri', size: 10, bold: false };
      cell.alignment = {
        vertical: 'middle',
        horizontal: column === 1 || column === 4 || column === 12 ? 'center' : 'left',
      };
      cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
      if (column === 12 && row.overdue) {
        cell.font = { name: 'Calibri', size: 10, bold: false, color: { argb: 'FFFF0000' } };
      }
      if (column === 4 && row.overdue) {
        cell.font = { name: 'Calibri', size: 10, bold: false, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF0000' } };
      }
    }
  }

  const widths = [6, 14, 12, 8, 18, 26, 10, 12, 18, 18, 18, 8, 12, 18];
  widths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

/** The V3 screen shows a summary table for these two reports, not the per-file export rows. */
export function closedBySummaryRows(data: ClosedByData): Array<{ dimension: string; value: string; files: number }> {
  const counts = (picker: (row: ClosedByFileRow) => string): Map<string, number> => {
    const map = new Map<string, number>();
    for (const row of data.rows) {
      const key = picker(row) || '—';
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  };
  const rows: Array<{ dimension: string; value: string; files: number }> = [];
  for (const [label, picker] of [
    ['Insurer', (row: ClosedByFileRow) => row.insurer],
    ['Department', (row: ClosedByFileRow) => row.department],
    ['File classification', (row: ClosedByFileRow) => row.classification],
  ] as const) {
    for (const [value, files] of [...counts(picker)].sort((left, right) => left[0].localeCompare(right[0]))) {
      rows.push({ dimension: label, value, files });
    }
  }
  return rows;
}

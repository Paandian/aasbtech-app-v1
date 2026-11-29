import ExcelJS from 'exceljs';

import { dateText, daysBetween, exactTatMax, reportReference, stageText } from './shared.js';

import type { TatRule } from '../casefiles/tat.js';
import type { ReportCasefile } from './shared.js';

const THIN = { style: 'thin' as const };
const DAY_MS = 24 * 60 * 60 * 1000;

export type OutstandingMasterRow = {
  no: number;
  vehicleNo: string;
  assigned: string;
  aging: number;
  branch: string;
  reference: string;
  type: string;
  status: string;
  adjuster: string;
  insurer: string;
  claimNo: string;
  tat: number | '';
  dueDate: string;
  overdue: boolean;
};

export type OutstandingMasterData = {
  asOf: Date;
  rows: OutstandingMasterRow[];
  totalOverdue: number;
  topInsurers: string[];
  topAdjusters: string[];
};

export function buildOutstandingMasterData(
  files: readonly ReportCasefile[],
  rules: readonly TatRule[],
  asOf: Date,
): OutstandingMasterData {
  const sorted = [...files].sort(
    (left, right) => (left.assigned_at?.getTime() ?? 0) - (right.assigned_at?.getTime() ?? 0),
  );
  const rows: OutstandingMasterRow[] = sorted.map((file, index) => {
    const tatMax = exactTatMax(rules, file.insurer_id, file.classification_id, file.assigned_at);
    const hasTat = tatMax !== null;
    const dueDays = tatMax ?? 30;
    const dueDate = file.assigned_at ? new Date(file.assigned_at.getTime() + dueDays * DAY_MS) : null;
    const tatValue = dueDate === null ? '' : Math.ceil((dueDate.getTime() - asOf.getTime()) / DAY_MS);
    return {
      no: index + 1,
      vehicleNo: (file.vehicle_no ?? '').toUpperCase(),
      assigned: dateText(file.assigned_at),
      aging: daysBetween(file.assigned_at, asOf) ?? 0,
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
      adjuster: file.adjuster_name ?? '',
      insurer: file.insurer_name ?? '',
      claimNo: file.claim_no ?? '',
      tat: tatValue,
      dueDate: dateText(dueDate),
      overdue: hasTat && typeof tatValue === 'number' && tatValue <= 0,
    };
  });

  const insurerCounts = new Map<string, number>();
  const adjusterCounts = new Map<string, number>();
  for (const row of rows) {
    if (row.insurer) insurerCounts.set(row.insurer, (insurerCounts.get(row.insurer) ?? 0) + 1);
    if (row.adjuster) adjusterCounts.set(row.adjuster, (adjusterCounts.get(row.adjuster) ?? 0) + 1);
  }
  const top = (counts: Map<string, number>): string[] =>
    [...counts.entries()]
      .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
      .slice(0, 3)
      .map(([name]) => name);

  return {
    asOf,
    rows,
    totalOverdue: rows.filter((row) => row.overdue).length,
    topInsurers: top(insurerCounts),
    topAdjusters: top(adjusterCounts),
  };
}

export function outstandingMasterFileName(data: OutstandingMasterData): string {
  const [day, month, year] = dateText(data.asOf).split('/');
  return `OutstandingMaster_${year}-${month}-${day}.xlsx`;
}

export async function buildOutstandingMasterWorkbook(data: OutstandingMasterData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Outstanding Master List');

  sheet.addRow([
    `OUTSTANDING ASSIGNMENT    |    Date of the report is generated: ${dateText(data.asOf)}    |    Total Outstanding Files: ${String(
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
    'ADJUSTER',
    'INSURER',
    'INSURER REF',
    'TAT',
    'DUE DATE',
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
      row.adjuster,
      row.insurer,
      row.claimNo,
      row.tat,
      row.dueDate,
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

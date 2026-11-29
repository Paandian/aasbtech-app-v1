import ExcelJS from 'exceljs';

import { daysBetween, exactTatMax, monthNameUpper } from './shared.js';

import type { TatRule } from '../casefiles/tat.js';
import type { ReportCasefile } from './shared.js';

export type ComplianceBranchRow = {
  code: string;
  name: string;
  complied: number;
  notComplied: number;
  total: number;
  percent: string;
};

export type ComplianceTableData = {
  month: string;
  insurerName: string;
  departmentName: string;
  className: string | null;
  branches: ComplianceBranchRow[];
  totalComplied: number;
  totalNotComplied: number;
  totalFiles: number;
  overallPercent: string;
  tatMax: number | null;
  tatLabel: string;
};

function columnLetter(column: number): string {
  let value = column;
  let text = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    text = String.fromCharCode(65 + remainder) + text;
    value = Math.floor((value - 1) / 26);
  }
  return text;
}

function percent(value: number, total: number): string {
  return total > 0 ? ((value / total) * 100).toFixed(2) : '0.00';
}

export function buildComplianceTableData(
  files: readonly ReportCasefile[],
  rules: readonly TatRule[],
  input: {
    month: string;
    insurerName: string;
    departmentName: string;
    className: string | null;
    branches: readonly { id: bigint; code: string; name: string }[];
  },
): ComplianceTableData {
  const byCode = new Map(
    input.branches.map((branch) => [
      branch.code,
      { code: branch.code, name: branch.name, complied: 0, notComplied: 0, total: 0, percent: '0.00' },
    ]),
  );
  // V3 only uses the exact insurer + classification rule; the UI sent a 30-day fallback for this report.
  const fallbackTat = (file: ReportCasefile): number => {
    const exact = exactTatMax(rules, file.insurer_id, file.classification_id, file.assigned_at);
    return exact ?? 30;
  };

  for (const file of files) {
    const branch = byCode.get(file.branch_code ?? '');
    if (!branch) continue;
    const days = daysBetween(file.assigned_at, file.closed_at) ?? 0;
    const complied = days <= fallbackTat(file);
    branch.total += 1;
    if (complied) branch.complied += 1;
    else branch.notComplied += 1;
  }

  const branches = [...byCode.values()]
    .sort((left, right) => left.code.localeCompare(right.code))
    .map((branch) => ({ ...branch, percent: percent(branch.complied, branch.total) }));
  const totalComplied = branches.reduce((sum, branch) => sum + branch.complied, 0);
  const totalNotComplied = branches.reduce((sum, branch) => sum + branch.notComplied, 0);
  const totalFiles = branches.reduce((sum, branch) => sum + branch.total, 0);

  const sample = files.find((file) => file.classification_id !== null) ?? files[0];
  const tatMax =
    input.className === null || sample === undefined
      ? null
      : exactTatMax(rules, sample.insurer_id, sample.classification_id, sample.assigned_at);
  const tatLabel =
    tatMax === null || input.className === null
      ? 'TAT NOT AVAILABLE'
      : `TAT - ${input.departmentName.toUpperCase()} - ${input.className.toUpperCase()} - ${String(tatMax)} DAYS`;

  return {
    ...input,
    branches,
    totalComplied,
    totalNotComplied,
    totalFiles,
    overallPercent: percent(totalComplied, totalFiles),
    tatMax,
    tatLabel,
  };
}

export function complianceTableFileName(data: ComplianceTableData): string {
  return `ComplianceTable_${data.insurerName.toUpperCase()}_${data.departmentName.toUpperCase()}_${data.month}.xlsx`;
}

export async function buildComplianceTableWorkbook(data: ComplianceTableData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Compliance Table');
  const lastColumn = data.branches.length + 2;
  const lastLetter = columnLetter(lastColumn);
  const year = data.month.split('-')[0];

  sheet.addRow([`${data.insurerName.toUpperCase()} - COMPLIANCE RATIO - ${monthNameUpper(data.month)} ${year}`]);
  sheet.mergeCells(`A1:${lastLetter}1`);
  sheet.getRow(1).height = 29;
  sheet.getCell('A1').font = { name: 'Calibri', size: 14, bold: true };
  sheet.getCell('A1').alignment = { vertical: 'middle', horizontal: 'left' };

  sheet.addRow([]);
  const titleText =
    data.className === null
      ? `${data.departmentName.toUpperCase()} FULL ASSIGNMENT COMPLIANCE RATIO - BASED ON CLOSED FILES`
      : `${data.departmentName.toUpperCase()} - ${data.className.toUpperCase()} ASSIGNMENT COMPLIANCE RATIO - "${data.insurerName.toUpperCase()}"`;
  sheet.addRow([titleText]);
  sheet.mergeCells(`A3:${lastLetter}3`);
  sheet.getRow(3).height = 31.5;
  for (let column = 1; column <= lastColumn; column += 1) {
    sheet.getRow(3).getCell(column).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF92D050' } };
  }
  sheet.getCell('A3').font = { name: 'Verdana', size: 11, bold: true };
  sheet.getCell('A3').alignment = { vertical: 'middle', horizontal: 'left' };

  const headerRow = sheet.addRow(['', ...data.branches.map((branch) => branch.code), 'TOTAL']);
  headerRow.height = 24.5;
  for (let column = 2; column <= lastColumn; column += 1) {
    const cell = headerRow.getCell(column);
    cell.font = { name: 'Tahoma', size: 11, bold: true };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEBF1DE' } };
    cell.value = String(cell.value).toUpperCase();
  }

  const addMetric = (label: string, values: (number | string)[], color?: string, bold = true): void => {
    const row = sheet.addRow([label, ...values]);
    row.height = 18;
    for (let column = 2; column <= lastColumn; column += 1) {
      const cell = row.getCell(column);
      cell.font = { name: 'Tahoma', size: 11, bold, ...(color ? { color: { argb: color } } : {}) };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    }
  };

  addMetric('Complied', [...data.branches.map((branch) => branch.complied), data.totalComplied], 'FF000000');
  addMetric(
    'Not Complied',
    [...data.branches.map((branch) => branch.notComplied), data.totalNotComplied],
    'FFFF0000',
    false,
  );
  addMetric('Total', [...data.branches.map((branch) => branch.total), data.totalFiles], 'FF000000');
  addMetric('Complied %', [...data.branches.map((branch) => branch.percent), data.overallPercent], 'FFFF0000');

  const footer = sheet.addRow([]);
  footer.height = 29;
  for (let column = 1; column <= lastColumn; column += 1) {
    footer.getCell(column).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEBF1DE' } };
  }
  footer.getCell(8).value = 'OVERALL RATIO';
  footer.getCell(8).font = { name: 'Tahoma', size: 14, bold: true };
  footer.getCell(8).alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.mergeCells(`H${String(sheet.rowCount)}:L${String(sheet.rowCount)}`);
  footer.getCell(lastColumn).value = data.overallPercent;
  footer.getCell(lastColumn).font = { name: 'Tahoma', size: 14, bold: true };
  footer.getCell(lastColumn).alignment = { vertical: 'middle', horizontal: 'center' };
  footer.getCell(1).value = data.tatLabel;
  footer.getCell(1).font = { name: 'Tahoma', size: 14, bold: true };
  footer.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.mergeCells(`A${String(sheet.rowCount)}:G${String(sheet.rowCount)}`);

  sheet.getColumn(1).width = 28;
  for (let column = 2; column <= lastColumn; column += 1) sheet.getColumn(column).width = 14;

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

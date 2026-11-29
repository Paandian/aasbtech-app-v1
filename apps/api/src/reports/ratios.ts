import ExcelJS from 'exceljs';

import { daysBetween, exactTatMax, monthNameUpper } from './shared.js';

import type { TatRule } from '../casefiles/tat.js';
import type { ReportCasefile } from './shared.js';

const THIN = { style: 'thin' as const };

export type RatioDimension = 'insurer' | 'branch';

export type RatioRow = {
  label: string;
  complied: number;
  notComplied: number;
  total: number;
  percent: string;
  isSummary: boolean;
};

export type RatioData = {
  dimension: RatioDimension;
  month: string;
  rows: RatioRow[];
};

type Group = {
  label: string;
  complied: number;
  notComplied: number;
  total: number;
  details: Map<string, { dept: string; classification: string; complied: number; notComplied: number; total: number }>;
};

function percent(complied: number, total: number): string {
  return total > 0 ? ((complied / total) * 100).toFixed(2) : '0.00';
}

/** V3 03.13: exact insurer + classification rule only; a miss is compliant. */
function compliant(file: ReportCasefile, rules: readonly TatRule[]): boolean {
  const tatMax = exactTatMax(rules, file.insurer_id, file.classification_id, file.assigned_at);
  const days = daysBetween(file.assigned_at, file.closed_at);
  if (days === null) return false;
  return tatMax === null || days <= tatMax;
}

export function aggregateRatio(
  files: readonly ReportCasefile[],
  dimension: RatioDimension,
  rules: readonly TatRule[],
  month: string,
): RatioData {
  const groups = new Map<string, Group>();

  for (const file of files) {
    // V3 report 3 skips files with no insurer. Report 2 keeps them as "Unknown".
    if (dimension === 'branch' && file.insurer_id === null) continue;

    const key = dimension === 'insurer' ? String(file.insurer_id ?? 'Unknown') : (file.branch_name ?? 'Unknown');
    const label = dimension === 'insurer' ? (file.insurer_name ?? 'Unknown') : (file.branch_name ?? 'Unknown');
    const group = groups.get(key) ?? { label, complied: 0, notComplied: 0, total: 0, details: new Map() };
    const didComply = compliant(file, rules);
    const dept = file.department_name ?? 'Unknown';
    const classification = file.classification_code ?? 'Unknown';
    const detailKey = `${dept}\u0000${classification}`;
    const detail = group.details.get(detailKey) ?? {
      dept,
      classification,
      complied: 0,
      notComplied: 0,
      total: 0,
    };

    group.total += 1;
    detail.total += 1;
    if (didComply) {
      group.complied += 1;
      detail.complied += 1;
    } else {
      group.notComplied += 1;
      detail.notComplied += 1;
    }
    group.details.set(detailKey, detail);
    groups.set(key, group);
  }

  const sorted = [...groups.values()].sort((left, right) =>
    left.label.toUpperCase().localeCompare(right.label.toUpperCase()),
  );
  const rows: RatioRow[] = [];
  for (const group of sorted) {
    rows.push({
      label: group.label,
      complied: group.complied,
      notComplied: group.notComplied,
      total: group.total,
      percent: percent(group.complied, group.total),
      isSummary: true,
    });
    for (const detail of [...group.details.values()].sort((left, right) => {
      const dept = left.dept.toUpperCase().localeCompare(right.dept.toUpperCase());
      return dept === 0 ? left.classification.toUpperCase().localeCompare(right.classification.toUpperCase()) : dept;
    })) {
      rows.push({
        label: `${group.label} - ${detail.dept} - ${detail.classification}`,
        complied: detail.complied,
        notComplied: detail.notComplied,
        total: detail.total,
        percent: percent(detail.complied, detail.total),
        isSummary: false,
      });
    }
  }

  return { dimension, month, rows };
}

export function ratioTotal(data: RatioData): { complied: number; notComplied: number; total: number; percent: string } {
  const summary = data.rows.filter((row) => row.isSummary);
  const complied = summary.reduce((sum, row) => sum + row.complied, 0);
  const notComplied = summary.reduce((sum, row) => sum + row.notComplied, 0);
  const total = summary.reduce((sum, row) => sum + row.total, 0);
  return { complied, notComplied, total, percent: percent(complied, total) };
}

export function ratioTitle(data: RatioData): string {
  return `COMPLIANCE RATIO BY ${data.dimension === 'insurer' ? 'INSURER' : 'BRANCH'} - BASED ON CLOSED FILES`;
}

export function ratioFileName(data: RatioData): string {
  return data.dimension === 'insurer' ? 'ComplianceRatio_InsurerDept_OK.xlsx' : 'ComplianceRatio_Branch.xlsx';
}

export async function buildRatioWorkbook(data: RatioData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Sheet1');

  sheet.addRow([ratioTitle(data), '', '', '', '']);
  sheet.mergeCells('A1:E1');
  const titleRow = sheet.getRow(1);
  titleRow.height = 32;
  titleRow.getCell(1).font = { name: 'Tahoma', size: 14, bold: true };
  titleRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  titleRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF92D050' } };

  const headerRow = sheet.addRow([
    data.dimension === 'insurer' ? 'INSURER' : 'BRANCH',
    'COMPLIED',
    'NOT COMPLIED',
    'TOTAL',
    'COMPLIED (%)',
  ]);
  headerRow.height = 35;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Tahoma', size: 12, bold: true, color: { argb: 'FF000000' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } };
    cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
    cell.value = String(cell.value).toUpperCase();
  });

  for (const row of data.rows) {
    const dataRow = sheet.addRow([row.label, row.complied, row.notComplied, row.total, row.percent]);
    dataRow.height = 18;
    dataRow.getCell(1).font = { name: 'Tahoma', size: 12, bold: row.isSummary };
    dataRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
    for (let column = 2; column <= 5; column += 1) {
      dataRow.getCell(column).font = { name: 'Tahoma', size: 12, bold: true };
      dataRow.getCell(column).alignment = { vertical: 'middle', horizontal: 'center' };
    }
    dataRow.getCell(3).font = { name: 'Tahoma', size: 12, bold: true, color: { argb: 'FFFF0000' } };
    dataRow.eachCell((cell) => {
      cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
    });
  }

  const totals = ratioTotal(data);
  const totalRow = sheet.addRow(['TOTAL', totals.complied, totals.notComplied, totals.total, totals.percent]);
  totalRow.height = 20;
  totalRow.getCell(1).font = { name: 'Tahoma', size: 13, bold: true };
  totalRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
  for (let column = 2; column <= 5; column += 1) {
    totalRow.getCell(column).font = { name: 'Tahoma', size: 13, bold: true };
    totalRow.getCell(column).alignment = { vertical: 'middle', horizontal: 'center' };
  }
  totalRow.getCell(3).font = { name: 'Tahoma', size: 13, bold: true, color: { argb: 'FFFF0000' } };
  totalRow.eachCell((cell) => {
    cell.border = {
      top: { style: 'medium' },
      left: THIN,
      bottom: { style: 'medium' },
      right: THIN,
    };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } };
  });

  sheet.getColumn(1).width = 28;
  for (let column = 2; column <= 5; column += 1) sheet.getColumn(column).width = 18;

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export function ratioSubtitle(data: RatioData): string {
  const year = data.month.split('-')[0];
  return `Closed files in ${monthNameUpper(data.month)} ${year}; compliance is days from assignment to closure against the insurer + classification TAT.`;
}

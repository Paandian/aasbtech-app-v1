import ExcelJS from 'exceljs';

import { dateText, daysBetween, exactTatMax, monthNameUpper } from './shared.js';

import type { TatRule } from '../casefiles/tat.js';
import type { ReportCasefile } from './shared.js';

const THIN = { style: 'thin' as const };

export type OutstandingDimension = 'insurer' | 'branch';

export type OutstandingSummaryRow = {
  label: string;
  withinTat: number;
  breachedTat: number;
  total: number;
  percent: string;
  isSummary: boolean;
};

export type OutstandingSummaryData = {
  dimension: OutstandingDimension;
  month: string;
  generatedAt: Date;
  rows: OutstandingSummaryRow[];
};

export type OutstandingDaysRow = {
  label: string;
  below30: number;
  above30: number;
  above45: number;
  above60: number;
  above90: number;
  total: number;
  isSummary: boolean;
};

export type OutstandingDaysTotals = Omit<OutstandingDaysRow, 'label' | 'isSummary'>;

export type OutstandingDaysData = {
  dimension: OutstandingDimension;
  /** The V3 title line; it differs between the month report and the date-range report. */
  title: string;
  asOf: Date;
  range: { start: Date; end: Date } | null;
  rows: OutstandingDaysRow[];
  totals: OutstandingDaysTotals;
};

function keyAndLabel(file: ReportCasefile, dimension: OutstandingDimension): { key: string; label: string } {
  if (dimension === 'branch') {
    return {
      key: String(file.branch_id ?? 'Unknown'),
      label: (file.branch_code || file.branch_name || 'Unknown').toUpperCase(),
    };
  }
  return {
    key: String(file.insurer_id ?? 'null'),
    label: (file.insurer_name ?? 'Unknown').toUpperCase(),
  };
}

function detailLabel(file: ReportCasefile): string {
  return `${(file.department_name ?? 'Unknown').toUpperCase()} - ${(file.classification_code ?? 'Unknown').toUpperCase()}`;
}

function percent(value: number, total: number): string {
  return total > 0 ? ((value / total) * 100).toFixed(2) : '0.00';
}

export function aggregateOutstandingSummary(
  files: readonly ReportCasefile[],
  dimension: OutstandingDimension,
  rules: readonly TatRule[],
  asOf: Date,
  month: string,
): OutstandingSummaryData {
  const groups = new Map<
    string,
    {
      label: string;
      withinTat: number;
      breachedTat: number;
      total: number;
      details: Map<string, { label: string; withinTat: number; breachedTat: number; total: number }>;
    }
  >();

  for (const file of files) {
    if (file.assigned_at === null || file.assigned_at > asOf) continue;
    const days = daysBetween(file.assigned_at, asOf) ?? 0;
    const tatMax = exactTatMax(rules, file.insurer_id, file.classification_id, file.assigned_at);
    const within = tatMax === null || days <= tatMax;
    const { key, label } = keyAndLabel(file, dimension);
    const group = groups.get(key) ?? { label, withinTat: 0, breachedTat: 0, total: 0, details: new Map() };
    const detailKey = `${file.department_id ?? 'null'}-${file.classification_id ?? 'null'}`;
    const detail = group.details.get(detailKey) ?? {
      label: detailLabel(file),
      withinTat: 0,
      breachedTat: 0,
      total: 0,
    };
    group.total += 1;
    detail.total += 1;
    if (within) {
      group.withinTat += 1;
      detail.withinTat += 1;
    } else {
      group.breachedTat += 1;
      detail.breachedTat += 1;
    }
    group.details.set(detailKey, detail);
    groups.set(key, group);
  }

  const rows: OutstandingSummaryRow[] = [];
  for (const group of [...groups.values()].sort((left, right) => left.label.localeCompare(right.label))) {
    rows.push({
      label: group.label,
      withinTat: group.withinTat,
      breachedTat: group.breachedTat,
      total: group.total,
      percent: percent(group.breachedTat, group.total),
      isSummary: true,
    });
    for (const detail of [...group.details.values()].sort((left, right) => left.label.localeCompare(right.label))) {
      rows.push({
        label: `${group.label} (${detail.label})`,
        withinTat: detail.withinTat,
        breachedTat: detail.breachedTat,
        total: detail.total,
        percent: percent(detail.breachedTat, detail.total),
        isSummary: false,
      });
    }
  }
  return { dimension, month, generatedAt: new Date(), rows };
}

export function outstandingSummaryTotals(data: OutstandingSummaryData): {
  withinTat: number;
  breachedTat: number;
  total: number;
  percent: string;
} {
  const summary = data.rows.filter((row) => row.isSummary);
  const withinTat = summary.reduce((sum, row) => sum + row.withinTat, 0);
  const breachedTat = summary.reduce((sum, row) => sum + row.breachedTat, 0);
  const total = summary.reduce((sum, row) => sum + row.total, 0);
  return { withinTat, breachedTat, total, percent: percent(breachedTat, total) };
}

function bucket(
  row: { below30: number; above30: number; above45: number; above60: number; above90: number; total: number },
  days: number,
): void {
  if (days < 30) row.below30 += 1;
  if (days >= 30 && days < 45) row.above30 += 1;
  if (days >= 45 && days < 60) row.above45 += 1;
  if (days >= 60 && days < 90) row.above60 += 1;
  if (days >= 90) row.above90 += 1;
  row.total += 1;
}

export function aggregateOutstandingDays(
  files: readonly ReportCasefile[],
  dimension: OutstandingDimension,
  asOf: Date,
  range: { start: Date; end: Date } | null,
): OutstandingDaysData {
  const groups = new Map<
    string,
    {
      label: string;
      below30: number;
      above30: number;
      above45: number;
      above60: number;
      above90: number;
      total: number;
      details: Map<string, OutstandingDaysRow>;
    }
  >();

  for (const file of files) {
    if (file.assigned_at === null) continue;
    if (range) {
      if (file.assigned_at < range.start || file.assigned_at > range.end) continue;
    } else if (file.assigned_at > asOf) {
      continue;
    }
    const days = daysBetween(file.assigned_at, asOf) ?? 0;
    const { key, label } = keyAndLabel(file, dimension);
    const group = groups.get(key) ?? {
      label,
      below30: 0,
      above30: 0,
      above45: 0,
      above60: 0,
      above90: 0,
      total: 0,
      details: new Map(),
    };
    bucket(group, days);
    const detailKey = `${file.department_id ?? 'null'}-${file.classification_id ?? 'null'}`;
    const detail = group.details.get(detailKey) ?? {
      label: detailLabel(file),
      below30: 0,
      above30: 0,
      above45: 0,
      above60: 0,
      above90: 0,
      total: 0,
      isSummary: false,
    };
    bucket(detail, days);
    group.details.set(detailKey, detail);
    groups.set(key, group);
  }

  const rows: OutstandingDaysRow[] = [];
  const totals: OutstandingDaysTotals = {
    below30: 0,
    above30: 0,
    above45: 0,
    above60: 0,
    above90: 0,
    total: 0,
  };
  for (const group of [...groups.values()].sort((left, right) => left.label.localeCompare(right.label))) {
    rows.push({
      label: group.label,
      below30: group.below30,
      above30: group.above30,
      above45: group.above45,
      above60: group.above60,
      above90: group.above90,
      total: group.total,
      isSummary: true,
    });
    totals.below30 += group.below30;
    totals.above30 += group.above30;
    totals.above45 += group.above45;
    totals.above60 += group.above60;
    totals.above90 += group.above90;
    totals.total += group.total;
    for (const detail of [...group.details.values()].sort((left, right) => left.label.localeCompare(right.label))) {
      rows.push({
        label: `${group.label} (${detail.label})`,
        below30: detail.below30,
        above30: detail.above30,
        above45: detail.above45,
        above60: detail.above60,
        above90: detail.above90,
        total: detail.total,
        isSummary: false,
      });
    }
  }

  const title = range
    ? `OUTSTANDING BY DAYS - ${dimension === 'branch' ? 'BRANCH' : 'INSURER'} - FROM ${dateText(range.start)} TO ${dateText(range.end)}`
    : `OUTSTANDING BY DAYS - ${dimension === 'branch' ? 'BRANCH' : 'INSURER'} - AS OF ${dateText(asOf)}`;
  return { dimension, title, asOf, range, rows, totals };
}

export function outstandingSummaryFileName(data: OutstandingSummaryData): string {
  return data.dimension === 'insurer'
    ? `Outstanding_Insurer_${data.month}.xlsx`
    : `Outstanding_Branch_${data.month}.xlsx`;
}

export function outstandingDaysFileName(data: OutstandingDaysData, month: string | null): string {
  if (data.dimension === 'insurer') {
    return `OutstandingDays_Insurer_${month ?? dateText(data.asOf).split('/').reverse().join('-')}.xlsx`;
  }
  if (data.range) {
    return `OutstandingDays_Branch_${dateText(data.range.start)
      .split('/')
      .reverse()
      .join('-')}_to_${dateText(data.range.end).split('/').reverse().join('-')}.xlsx`;
  }
  return `OutstandingDays_Branch_${month ?? dateText(data.asOf).split('/').reverse().join('-')}.xlsx`;
}

function summaryTitle(data: OutstandingSummaryData): string {
  const year = data.month.split('-')[0];
  return `OUTSTANDING ASSIGNMENT SUMMARY ${monthNameUpper(data.month)} ${year} - BY ${
    data.dimension === 'insurer' ? 'INSURER' : 'BRANCH'
  } (Report generated: ${dateText(data.generatedAt)})`;
}

export async function buildOutstandingSummaryWorkbook(data: OutstandingSummaryData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(data.dimension === 'insurer' ? 'Outstanding (Insurer)' : 'Outstanding (Branch)');

  sheet.addRow([summaryTitle(data), '', '', '', '']);
  sheet.mergeCells('A1:E1');
  const titleRow = sheet.getRow(1);
  titleRow.height = 32;
  titleRow.getCell(1).font = { name: 'Tahoma', size: 12, bold: true };
  titleRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  titleRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF76933C' } };

  const headerRow = sheet.addRow([
    data.dimension === 'insurer' ? 'INSURER' : 'BRANCH',
    'WITHIN TAT',
    'TAT BREACH',
    'TOTAL',
    'BREACH PERCENTAGE',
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
    const dataRow = sheet.addRow([row.label, row.withinTat, row.breachedTat, row.total, row.percent]);
    dataRow.height = 18;
    dataRow.getCell(1).font = { name: 'Tahoma', size: 12, bold: row.isSummary };
    dataRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
    for (let column = 2; column <= 5; column += 1) {
      dataRow.getCell(column).font = { name: 'Tahoma', size: 12, bold: row.isSummary };
      dataRow.getCell(column).alignment = { vertical: 'middle', horizontal: 'center' };
    }
    dataRow.getCell(3).font = { name: 'Tahoma', size: 12, bold: true, color: { argb: 'FFFF0000' } };
    const value = Number(row.percent);
    if (value > 80) {
      dataRow.getCell(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF6600' } };
      dataRow.getCell(5).font = { name: 'Tahoma', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
    } else if (value >= 50) {
      dataRow.getCell(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFB366' } };
    }
    dataRow.eachCell((cell) => {
      cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
    });
  }

  const totals = outstandingSummaryTotals(data);
  const totalRow = sheet.addRow(['TOTAL', totals.withinTat, totals.breachedTat, totals.total, totals.percent]);
  totalRow.height = 18;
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

export async function buildOutstandingDaysWorkbook(data: OutstandingDaysData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(
    data.dimension === 'insurer' ? 'Outstanding By Days (Insurer)' : 'Outstanding By Days (Branch)',
  );

  sheet.addRow([data.title, '', '', '', '', '', '']);
  sheet.mergeCells('A1:G1');
  const titleRow = sheet.getRow(1);
  titleRow.height = 32;
  titleRow.getCell(1).font = { name: 'Calibri', size: 12, bold: true };
  titleRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };

  const headerRow = sheet.addRow([
    data.dimension === 'insurer' ? 'INSURER' : 'BRANCH',
    'OUTSTANDING BELOW 30 DAYS',
    'OUTSTANDING ABOVE 30 DAYS',
    'OUTSTANDING ABOVE 45 DAYS',
    'OUTSTANDING ABOVE 60 DAYS',
    'OUTSTANDING ABOVE 90 DAYS',
    `TOTAL AS AT ${dateText(data.asOf)}`,
  ]);
  headerRow.height = 35;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF002060' } };
    cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
  });

  for (const row of data.rows) {
    const dataRow = sheet.addRow([
      row.label,
      row.below30,
      row.above30,
      row.above45,
      row.above60,
      row.above90,
      row.total,
    ]);
    dataRow.height = 18;
    dataRow.getCell(1).font = { name: 'Calibri', size: 11, bold: row.isSummary };
    dataRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
    for (let column = 2; column <= 7; column += 1) {
      dataRow.getCell(column).font = { name: 'Calibri', size: 11, bold: false };
      dataRow.getCell(column).alignment = { vertical: 'middle', horizontal: 'center' };
    }
    dataRow.eachCell((cell) => {
      cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
    });
  }

  const totalRow = sheet.addRow([
    'TOTAL',
    data.totals.below30,
    data.totals.above30,
    data.totals.above45,
    data.totals.above60,
    data.totals.above90,
    data.totals.total,
  ]);
  totalRow.height = 18;
  totalRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF002060' } };
    cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
    cell.value = String(cell.value).toUpperCase();
  });

  const newFilesRow = sheet.addRow(['', '', '', '', '', 'NEW FILES', '']);
  newFilesRow.height = 18;
  newFilesRow.getCell(6).font = { name: 'Calibri', size: 11, bold: true };
  newFilesRow.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };

  const grandRow = sheet.addRow(['', '', '', '', '', 'GRAND TOTAL', data.totals.total]);
  grandRow.height = 18;
  grandRow.getCell(6).font = { name: 'Calibri', size: 11, bold: true };
  grandRow.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };
  grandRow.getCell(7).font = { name: 'Calibri', size: 11, bold: true };
  grandRow.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };

  sheet.getColumn(1).width = 38;
  for (let column = 2; column <= 7; column += 1) sheet.getColumn(column).width = 18;

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

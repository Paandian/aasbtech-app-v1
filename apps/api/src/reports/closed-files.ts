import ExcelJS from 'exceljs';

import { fileDisposition } from '../documents/file.js';

/**
 * Report 1 — Closed Files by Department (V3 `closedFiles.controller.js`).
 *
 * The V3 screen groups by branch even though the report is named "by department"; the department is a filter. The
 * workbook is a deliberate copy of the V3 layout: same title merge, fill colours, fonts, row heights, widths, total and
 * grand-total rows. Counts in the TOTAL row become text cells because V3 calls `String(value).toUpperCase()` on them.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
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

const THIN = { style: 'thin' as const };

export type ClosedFilesSource = {
  branch_name: string | null;
  received_at: Date | null;
  insurer_assigned_at: Date | null;
  closed_at: Date | null;
};

export type ClosedFilesRow = {
  branch: string;
  below30: number;
  above30: number;
  above45: number;
  above60: number;
  above90: number;
  total: number;
};

export type ClosedFilesTotals = Omit<ClosedFilesRow, 'branch'>;

export type ClosedFilesMeta = {
  month: string;
  departmentName: string;
  classificationName: string;
};

export type ClosedFilesData = {
  meta: ClosedFilesMeta;
  rows: ClosedFilesRow[];
  totals: ClosedFilesTotals;
};

export function monthParts(month: string): { year: number; monthNumber: number; key: string; label: string } {
  const [yearText, monthText] = month.split('-');
  const year = Number(yearText);
  const monthNumber = Number(monthText);
  return {
    year,
    monthNumber,
    key: month,
    label: `${MONTHS[monthNumber - 1] ?? month} ${String(year)}`,
  };
}

/** V3 buckets: below 30, 30–44, 45–59, 60–89 and 90+. */
export function aggregateClosedFiles(files: readonly ClosedFilesSource[], meta: ClosedFilesMeta): ClosedFilesData {
  const buckets = new Map<string, ClosedFilesRow>();

  for (const file of files) {
    const branch = file.branch_name ?? 'Unknown';
    const row = buckets.get(branch) ?? {
      branch,
      below30: 0,
      above30: 0,
      above45: 0,
      above60: 0,
      above90: 0,
      total: 0,
    };

    const startedAt = file.received_at ?? file.insurer_assigned_at;
    const days =
      startedAt && file.closed_at ? Math.abs(Math.floor((file.closed_at.getTime() - startedAt.getTime()) / DAY_MS)) : 0;

    if (days < 30) row.below30 += 1;
    if (days >= 30 && days < 45) row.above30 += 1;
    if (days >= 45 && days < 60) row.above45 += 1;
    if (days >= 60 && days < 90) row.above60 += 1;
    if (days >= 90) row.above90 += 1;
    row.total += 1;
    buckets.set(branch, row);
  }

  const rows = [...buckets.values()].sort((left, right) => left.branch.localeCompare(right.branch));
  const totals: ClosedFilesTotals = {
    below30: 0,
    above30: 0,
    above45: 0,
    above60: 0,
    above90: 0,
    total: 0,
  };
  for (const row of rows) {
    totals.below30 += row.below30;
    totals.above30 += row.above30;
    totals.above45 += row.above45;
    totals.above60 += row.above60;
    totals.above90 += row.above90;
    totals.total += row.total;
  }

  return { meta, rows, totals };
}

function addTitle(sheet: ExcelJS.Worksheet, data: ClosedFilesData): void {
  const title = `${data.meta.departmentName.toUpperCase()} CLOSED FILES - ${monthParts(data.meta.month).label} (${data.meta.classificationName})`;
  sheet.addRow([title]);
  sheet.mergeCells('A1:G1');
  const titleRow = sheet.getRow(1);
  titleRow.height = 41.25;
  titleRow.getCell(1).font = { name: 'Tahoma', size: 14, bold: true };
  titleRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
  titleRow.getCell(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE2EFDA' },
  };
}

function addHeader(sheet: ExcelJS.Worksheet): void {
  sheet.addRow([
    'BRANCH',
    'BELOW 30 DAYS',
    'ABOVE 30 DAYS',
    'ABOVE 45 DAYS',
    'ABOVE 60 DAYS',
    'ABOVE 90 DAYS',
    'TOTAL',
  ]);
  const headerRow = sheet.getRow(2);
  headerRow.height = 42;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Tahoma', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF548235' } };
    cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
    cell.value = String(cell.value).toUpperCase();
  });
}

/** The V3 workbook for report 1. Kept in one function so a test can reload it and inspect every styled cell. */
export async function buildClosedFilesWorkbook(data: ClosedFilesData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Compliance Report');

  addTitle(sheet, data);
  addHeader(sheet);

  if (data.rows.length === 0) {
    sheet.addRow(['No data found for the selected filters.']);
    sheet.mergeCells('A3:G3');
    const messageRow = sheet.getRow(3);
    messageRow.height = 24;
    messageRow.getCell(1).font = { name: 'Tahoma', size: 13, italic: true };
    messageRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
  } else {
    let rowIndex = 3;
    for (const row of data.rows) {
      sheet.addRow([
        row.branch.toUpperCase(),
        row.below30,
        row.above30,
        row.above45,
        row.above60,
        row.above90,
        row.total,
      ]);
      const dataRow = sheet.getRow(rowIndex);
      dataRow.height = 18;
      dataRow.eachCell((cell, column) => {
        cell.font = { name: 'Tahoma', size: 12, bold: true };
        cell.alignment = { vertical: 'middle', horizontal: column === 1 ? 'left' : 'center' };
        cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
      });
      rowIndex += 1;
    }

    sheet.addRow([
      'TOTAL',
      data.totals.below30,
      data.totals.above30,
      data.totals.above45,
      data.totals.above60,
      data.totals.above90,
      data.totals.total,
    ]);
    const totalRow = sheet.getRow(rowIndex);
    totalRow.height = 18;
    totalRow.eachCell((cell, column) => {
      cell.font = { name: 'Tahoma', size: 12, bold: true };
      cell.alignment = { vertical: 'middle', horizontal: column === 1 ? 'left' : 'center' };
      cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
      // V3 quirk: the TOTAL row's counts are stored as text, not numbers.
      cell.value = String(cell.value).toUpperCase();
    });

    sheet.addRow(['', '', '', 'GRAND TOTAL', '', '', data.totals.total]);
    const grandRowNumber = rowIndex + 1;
    const grandTotalRow = sheet.getRow(grandRowNumber);
    grandTotalRow.height = 47.25;
    sheet.mergeCells(`D${String(grandRowNumber)}:F${String(grandRowNumber)}`);
    grandTotalRow.getCell(4).font = { name: 'Tahoma', size: 16, bold: true };
    grandTotalRow.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
    grandTotalRow.getCell(4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF70AD47' } };
    grandTotalRow.getCell(4).value = 'GRAND TOTAL';
    grandTotalRow.getCell(7).font = { name: 'Tahoma', size: 20, bold: true };
    grandTotalRow.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };
    grandTotalRow.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2EFDA' } };
    grandTotalRow.getCell(7).value = data.totals.total;
  }

  sheet.getColumn(1).width = 22;
  for (let column = 2; column <= 7; column += 1) sheet.getColumn(column).width = 18;

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

/** V3: `{departmentName}_ClosedFiles_{YYYY}{MM}.xlsx`. */
export function closedFilesFileName(data: ClosedFilesData): string {
  const { year, monthNumber } = monthParts(data.meta.month);
  return `${data.meta.departmentName}_ClosedFiles_${String(year)}${String(monthNumber).padStart(2, '0')}.xlsx`;
}

export function closedFilesDisposition(data: ClosedFilesData): string {
  return fileDisposition(closedFilesFileName(data));
}

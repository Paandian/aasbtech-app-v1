import ExcelJS from 'exceljs';

import { outstandingSummaryTotals } from './outstanding.js';
import { dateText, longDateText } from './shared.js';

import type { OutstandingSummaryData } from './outstanding.js';

const THIN = { style: 'thin' as const };

export function outstandingByAdjusterCriteria(input: {
  adjusterName: string | null;
  departmentName: string | null;
  classificationName: string | null;
  asOf: Date;
}): string {
  return `Outstanding Assignment for "${input.adjusterName ?? 'ALL ADJUSTERS'}" in "${
    input.departmentName ?? 'ALL DEPARTMENT'
  }" (${input.classificationName ?? 'ALL CLASSIFICATION'}) until "${dateText(input.asOf)}"`;
}

export function outstandingByAdjusterFileName(asOf: Date): string {
  const [day, month, year] = dateText(asOf).split('/');
  return `Outstanding_Insurer_${year}-${month}-${day}.xlsx`;
}

export async function buildOutstandingByAdjusterWorkbook(
  data: OutstandingSummaryData,
  criteria: string,
  asOf: Date,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Outstanding (Insurer)');

  sheet.addRow([
    `OUTSTANDING ASSIGNMENT SUMMARY AS OF ${longDateText(asOf)} - BY INSURER (Report generated: ${dateText(data.generatedAt)})`,
  ]);
  sheet.mergeCells('A1:E1');
  sheet.getRow(1).height = 32;
  sheet.getCell('A1').font = { name: 'Tahoma', size: 12, bold: true };
  sheet.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF76933C' } };

  sheet.addRow([criteria]);
  sheet.mergeCells('A2:E2');
  sheet.getRow(2).height = 22;
  sheet.getCell('A2').font = { name: 'Tahoma', size: 11, italic: true };
  sheet.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

  const headerRow = sheet.addRow(['INSURER', 'WITHIN TAT', 'TAT BREACH', 'TOTAL', 'BREACH PERCENTAGE']);
  headerRow.height = 35;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Tahoma', size: 12, bold: true, color: { argb: 'FF000000' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } };
    cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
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

import ExcelJS from 'exceljs';

import { dateText, monthNameUpper } from './shared.js';

import type { ReportCasefile } from './shared.js';

const THIN = { style: 'thin' as const };

export type ReceivedGroup = {
  code: string;
  name: string;
  total: number;
  details: Array<{ label: string; total: number }>;
};

export type ReceivedData = {
  month: string | null;
  range: { start: Date; end: Date } | null;
  generatedAt: Date;
  groups: ReceivedGroup[];
  total: number;
};

export function buildReceivedData(
  files: readonly ReportCasefile[],
  range: { start: Date; end: Date } | null,
  month: string | null,
): ReceivedData {
  const groups = new Map<string, { code: string; name: string; total: number; details: Map<string, number> }>();
  for (const file of files) {
    if (file.assigned_at === null) continue;
    if (range && (file.assigned_at < range.start || file.assigned_at > range.end)) continue;
    const key = String(file.insurer_id ?? 'null');
    const group = groups.get(key) ?? {
      code: (file.insurer_name ?? 'Unknown').toUpperCase(),
      name: file.insurer_name ?? 'Unknown',
      total: 0,
      details: new Map<string, number>(),
    };
    const detailKey = `${file.department_name ?? 'Unknown'}\u0000${file.classification_code ?? 'Unknown'}`;
    group.total += 1;
    group.details.set(detailKey, (group.details.get(detailKey) ?? 0) + 1);
    groups.set(key, group);
  }

  const result = [...groups.values()]
    .sort((left, right) => left.code.localeCompare(right.code))
    .map((group) => ({
      code: group.code,
      name: group.name,
      total: group.total,
      details: [...group.details.entries()]
        .map(([key, total]) => {
          const [dept, classification] = key.split('\u0000');
          return { label: `${group.code} (${dept ?? 'Unknown'} - ${classification ?? 'Unknown'})`, total };
        })
        .sort((left, right) => left.label.localeCompare(right.label)),
    }));
  return {
    month,
    range,
    generatedAt: new Date(),
    groups: result,
    total: result.reduce((sum, group) => sum + group.total, 0),
  };
}

export function receivedFileName(data: ReceivedData): string {
  if (data.range) {
    return `Received_Insurer_${dateText(data.range.start).split('/').reverse().join('-')}_to_${dateText(data.range.end)
      .split('/')
      .reverse()
      .join('-')}.xlsx`;
  }
  return `Received_Insurer_${data.month ?? 'all'}.xlsx`;
}

export async function buildReceivedWorkbook(data: ReceivedData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Received (Insurer)');

  const title = data.range
    ? `RECEIVED ASSIGNMENT SUMMARY (${dateText(data.range.start)} to ${dateText(data.range.end)}) - BY INSURER`
    : `RECEIVED ASSIGNMENT SUMMARY ${monthNameUpper(data.month ?? '')} ${data.month?.split('-')[0] ?? ''} - BY INSURER`;
  sheet.addRow([title, '']);
  sheet.mergeCells('A1:C1');
  sheet.getRow(1).height = 32;
  sheet.getCell('A1').font = { name: 'Tahoma', size: 12, bold: true };
  sheet.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF76933C' } };

  sheet.addRow([`(Report generated: ${dateText(data.generatedAt)})`, '']);
  sheet.mergeCells('A2:C2');
  sheet.getRow(2).height = 20;
  sheet.getCell('A2').font = { name: 'Tahoma', size: 10, italic: true };
  sheet.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center' };

  const headerRow = sheet.addRow(['NO.', 'INSURER', 'TOTAL']);
  headerRow.height = 35;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Tahoma', size: 12, bold: true, color: { argb: 'FF000000' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } };
    cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
    cell.value = String(cell.value).toUpperCase();
  });

  data.groups.forEach((group, index) => {
    const summaryRow = sheet.addRow([index + 1, group.code, group.total]);
    summaryRow.height = 18;
    summaryRow.getCell(1).font = { name: 'Tahoma', size: 12, bold: true };
    summaryRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    summaryRow.getCell(2).font = { name: 'Tahoma', size: 12, bold: true };
    summaryRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };
    summaryRow.getCell(3).font = { name: 'Tahoma', size: 12, bold: true };
    summaryRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
    summaryRow.eachCell((cell) => {
      cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
    });

    group.details.forEach((detail, detailIndex) => {
      const detailRow = sheet.addRow([`${index + 1}.${detailIndex + 1}`, detail.label, detail.total]);
      detailRow.height = 18;
      detailRow.getCell(1).font = { name: 'Tahoma', size: 12 };
      detailRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
      detailRow.getCell(2).font = { name: 'Tahoma', size: 12 };
      detailRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };
      detailRow.getCell(3).font = { name: 'Tahoma', size: 12 };
      detailRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
      detailRow.eachCell((cell) => {
        cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
      });
    });
  });

  const totalRow = sheet.addRow(['', 'TOTAL', data.total]);
  totalRow.height = 18;
  totalRow.getCell(2).font = { name: 'Tahoma', size: 13, bold: true };
  totalRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };
  totalRow.getCell(3).font = { name: 'Tahoma', size: 13, bold: true };
  totalRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
  totalRow.eachCell((cell) => {
    cell.border = {
      top: { style: 'medium' },
      left: THIN,
      bottom: { style: 'medium' },
      right: THIN,
    };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } };
  });

  sheet.getColumn(1).width = 10;
  sheet.getColumn(2).width = 28;
  sheet.getColumn(3).width = 10;

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

import ExcelJS from 'exceljs';

import { dateText, daysBetween, exactTatMax, ratioCalculatorReference } from './shared.js';

import type { TatRule } from '../casefiles/tat.js';
import type { ReportCasefile } from './shared.js';

const THIN = { style: 'thin' as const };

export type RatioCalculatorFile = {
  no: number;
  vehicleNo: string;
  branchName: string;
  reference: string;
  type: string;
  amount: string;
  doa: string;
  dos: string;
  days: number;
  complied: boolean;
};

export type RatioCalculatorInsurer = {
  id: string;
  name: string;
  rows: RatioCalculatorFile[];
  complied: number;
  breached: number;
  total: number;
};

export type RatioCalculatorData = {
  month: string;
  insurers: RatioCalculatorInsurer[];
};

function amountText(value: number | null): string {
  return value ? value.toLocaleString('en-MY', { minimumFractionDigits: 2 }) : '';
}

export function buildRatioCalculatorData(
  files: readonly ReportCasefile[],
  rules: readonly TatRule[],
  month: string,
): RatioCalculatorData {
  const groups = new Map<string, RatioCalculatorInsurer>();
  const sorted = [...files].sort((left, right) => {
    const leftDays = daysBetween(left.assigned_at, left.closed_at) ?? 0;
    const rightDays = daysBetween(right.assigned_at, right.closed_at) ?? 0;
    return rightDays - leftDays;
  });

  for (const file of sorted) {
    if (file.insurer_id === null) continue;
    const key = String(file.insurer_id);
    const group = groups.get(key) ?? {
      id: key,
      name: file.insurer_name ?? 'Unknown',
      rows: [],
      complied: 0,
      breached: 0,
      total: 0,
    };
    const days = daysBetween(file.assigned_at, file.closed_at) ?? 0;
    const tatMax = exactTatMax(rules, file.insurer_id, file.classification_id, file.assigned_at);
    const complied = tatMax === null || days <= tatMax;
    group.rows.push({
      no: group.rows.length + 1,
      vehicleNo: (file.vehicle_no ?? '').toUpperCase(),
      branchName: file.branch_name ?? '',
      reference: ratioCalculatorReference({
        id: file.id,
        assignedAt: file.assigned_at,
        departmentName: file.department_name,
        branchName: file.branch_name,
      }),
      type: (file.department_name ?? '').toUpperCase(),
      amount: amountText(file.invoice_total),
      doa: dateText(file.assigned_at),
      dos: dateText(file.closed_at),
      days,
      complied,
    });
    group.total += 1;
    if (complied) group.complied += 1;
    else group.breached += 1;
    groups.set(key, group);
  }

  return {
    month,
    insurers: [...groups.values()].sort((left, right) => left.name.localeCompare(right.name)),
  };
}

export function ratioCalculatorTotals(data: RatioCalculatorData): {
  complied: number;
  breached: number;
  total: number;
  percent: string;
} {
  const complied = data.insurers.reduce((sum, insurer) => sum + insurer.complied, 0);
  const breached = data.insurers.reduce((sum, insurer) => sum + insurer.breached, 0);
  const total = data.insurers.reduce((sum, insurer) => sum + insurer.total, 0);
  return {
    complied,
    breached,
    total,
    percent: total > 0 ? ((breached / total) * 100).toFixed(2) : '0.00',
  };
}

export function ratioCalculatorFileName(data: RatioCalculatorData): string {
  return `RatioCalculator_${data.month}.xlsx`;
}

export async function buildRatioCalculatorWorkbook(data: RatioCalculatorData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  for (const insurer of data.insurers) {
    const sheet = workbook.addWorksheet(insurer.name.slice(0, 31));

    sheet.addRow([insurer.name.toUpperCase()]);
    sheet.mergeCells('A1:I1');
    sheet.getRow(1).height = 24;
    sheet.getCell('A1').font = { name: 'Calibri', size: 16, bold: true };
    sheet.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };

    sheet.addRow([`RATIO - MONTH ${data.month.toUpperCase()}`]);
    sheet.mergeCells('A2:I2');
    sheet.getRow(2).height = 32;
    sheet.getCell('A2').font = { name: 'Calibri', size: 11, bold: true };
    sheet.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center' };

    const percent = insurer.total > 0 ? ((insurer.breached / insurer.total) * 100).toFixed(2) : '0.00';
    sheet.addRow([`TOTAL RATIO PERCENTAGE: ${percent}%`]);
    sheet.mergeCells('A3:I3');
    sheet.getRow(3).height = 22;
    sheet.getCell('A3').font = { name: 'Calibri', size: 11, bold: true };
    sheet.getCell('A3').alignment = { vertical: 'middle', horizontal: 'center' };

    const headerRow = sheet.addRow(['NO', 'VEHICLENO', 'BRANCH', 'REF', 'TYPE', 'AMOUNT', 'DOA', 'DOS', 'DAYS']);
    headerRow.height = 22;
    headerRow.eachCell((cell) => {
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF76933C' } };
      cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
      cell.value = String(cell.value).toUpperCase();
    });

    for (const row of insurer.rows) {
      const dataRow = sheet.addRow([
        row.no,
        row.vehicleNo,
        row.branchName,
        row.reference,
        row.type,
        row.amount,
        row.doa,
        row.dos,
        row.days,
      ]);
      dataRow.height = 18;
      dataRow.eachCell((cell, column) => {
        cell.font = { name: 'Calibri', size: 10, bold: column === 9 };
        cell.alignment = { vertical: 'middle', horizontal: column === 6 ? 'right' : 'center' };
        cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
        cell.value = String(cell.value).toUpperCase();
      });
    }

    sheet.getColumn(1).width = 6;
    sheet.getColumn(2).width = 14;
    sheet.getColumn(3).width = 18;
    sheet.getColumn(4).width = 26;
    sheet.getColumn(5).width = 10;
    sheet.getColumn(6).width = 14;
    sheet.getColumn(7).width = 12;
    sheet.getColumn(8).width = 12;
    sheet.getColumn(9).width = 8;
  }

  if (data.insurers.length === 0) {
    const sheet = workbook.addWorksheet('Ratio Calculator');
    sheet.getCell('A1').value = 'TOTAL RATIO PERCENTAGE: 0.00%';
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

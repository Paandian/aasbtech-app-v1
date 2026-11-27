import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';

import { buildCasefileWorkbook, exportStageLabel, type ExportRow } from './excel.js';

const row: ExportRow = {
  handler: 'Zuwardi Azer',
  claimNo: 'K8149104-D1',
  insuredName: 'AHMAD KAMARRUDIN',
  vehicleNo: 'DDS4000',
  insurer: 'Etiqa General Takaful Berhad',
  claimType: 'THEFT',
  branch: 'Kota Bharu',
  department: 'THEFT',
  fileClassification: 'ODI',
  adjuster: 'RAJA RIZAL',
  aasbRef: 'AA/THEFT/ODI/198483/24/KB',
  dateOfAssign: '15/04/2024',
  dateOfLoss: '25/11/2023',
  days: 956,
  acknowledgementDate: '15/04/2024',
  submissionDate: '03/07/2024',
  status: 'CLOSED',
  invoiceNo: 'KB15338',
  invoiceTotal: 631.8,
};

describe('buildCasefileWorkbook', () => {
  it('reproduces the V3 File Report layout', async () => {
    const buffer = await buildCasefileWorkbook([row], 'FILTERED BY: None', new Date('2026-11-27T00:00:00Z'));
    const workbook = new ExcelJS.Workbook();
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    await workbook.xlsx.load(arrayBuffer);
    const sheet = workbook.getWorksheet('File Report');
    expect(sheet).toBeDefined();
    if (!sheet) return;

    const titleValue = sheet.getCell('A1').value as { formula: string; result: string };
    expect(titleValue.result).toBe('AASB FILE REPORT | 27/11/2026 | TOTAL: 1');
    expect(titleValue.formula.startsWith('=')).toBe(false);
    expect(sheet.getCell('A2').value).toBe('FILTERED BY: None');
    expect(sheet.getCell('A4').value).toBe('NO.');
    expect(sheet.getCell('T4').value).toBe('INVOICE AMOUNT');
    expect(sheet.getCell('A4').fill).toMatchObject({ type: 'pattern', fgColor: { argb: 'FFDDEEFF' } });

    expect(sheet.getCell('B5').value).toBe('Zuwardi Azer');
    expect(sheet.getCell('L5').value).toBe('AA/THEFT/ODI/198483/24/KB');
    expect(sheet.getCell('O5').value).toBe(956);
    expect(sheet.getCell('R5').value).toBe('CLOSED');
    expect(sheet.getCell('T5').value).toBe(631.8);

    expect(sheet.autoFilter).toBe('A4:T4');
    expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: 4 });
    expect(sheet.getColumn(2).width).toBeCloseTo(29.78, 1);
  });
});

describe('exportStageLabel', () => {
  it('uses the V3 report wording', () => {
    expect(exportStageLabel('INVE')).toBe('UNDER INVESTIGATION');
    expect(exportStageLabel('CLO')).toBe('CLOSED');
    expect(exportStageLabel(null)).toBe('');
  });
});

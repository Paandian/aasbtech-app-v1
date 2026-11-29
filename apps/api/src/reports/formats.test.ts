import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';

import { buildClosedByData, buildClosedByWorkbook, closedByFileName } from './closed-by.js';
import { buildComplianceTableData, buildComplianceTableWorkbook } from './compliance-table.js';
import { buildOutstandingByAdjusterWorkbook, outstandingByAdjusterCriteria } from './outstanding-by-adjuster.js';
import { buildOutstandingMasterData, buildOutstandingMasterWorkbook } from './outstanding-master.js';
import {
  aggregateOutstandingDays,
  aggregateOutstandingSummary,
  buildOutstandingDaysWorkbook,
  buildOutstandingSummaryWorkbook,
} from './outstanding.js';
import { buildRatioCalculatorData, buildRatioCalculatorWorkbook } from './ratio-calculator.js';
import { buildReceivedData, buildReceivedWorkbook } from './received.js';

import type { TatRule } from '../casefiles/tat.js';
import type { ReportCasefile } from './shared.js';

const rules: TatRule[] = [
  {
    insurer_id: 1n,
    file_classification_id: 10n,
    alert_days: 20,
    max_days: 30,
    effective_from: new Date(Date.UTC(2020, 0, 1)),
    effective_to: null,
  },
];

function file(overrides: Partial<ReportCasefile> = {}): ReportCasefile {
  return {
    id: 123n,
    phase: 'CLOSED',
    work_state: 'DONE',
    legacy_stage: 'CLO',
    branch_id: 2n,
    branch_code: 'KL',
    branch_name: 'Kuala Lumpur',
    department_id: 3n,
    department_name: 'Motor',
    classification_id: 10n,
    classification_code: 'ODI',
    insurer_id: 1n,
    insurer_name: 'Etiqa',
    received_at: new Date(Date.UTC(2026, 10, 1)),
    insurer_assigned_at: null,
    created_at: new Date(Date.UTC(2026, 9, 1)),
    closed_at: new Date(Date.UTC(2026, 10, 21)),
    cancelled_at: null,
    invoiced_at: new Date(Date.UTC(2026, 10, 25)),
    claim_no: 'C1',
    vehicle_no: 'abc123',
    invoice_total: 1234.5,
    adjuster_id: 5n,
    adjuster_name: 'raja',
    clerk_id: 6n,
    clerk_name: 'clerk',
    investigation_completed_at: new Date(Date.UTC(2026, 10, 21)),
    assigned_at: new Date(Date.UTC(2026, 10, 1)),
    ...overrides,
  };
}

async function load(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  await workbook.xlsx.load(arrayBuffer);
  return workbook;
}

describe('outstanding workbook formats', () => {
  it('builds the V3 outstanding summary sheet', async () => {
    const data = aggregateOutstandingSummary([file()], 'insurer', rules, new Date(Date.UTC(2026, 10, 30)), '2026-11');
    const workbook = await load(await buildOutstandingSummaryWorkbook(data));
    const sheet = workbook.getWorksheet('Outstanding (Insurer)');
    expect(sheet?.getCell('A1').value).toContain('OUTSTANDING ASSIGNMENT SUMMARY NOVEMBER 2026 - BY INSURER');
    expect(sheet?.getCell('A1').fill).toMatchObject({ fgColor: { argb: 'FF76933C' } });
    expect(sheet?.getCell('A2').value).toBe('INSURER');
    expect(sheet?.getCell('A3').value).toBe('ETIQA');
    expect(sheet?.getCell('B3').value).toBe(1);
    expect(sheet?.getCell('A5').value).toBe('TOTAL');
    expect(sheet?.getCell('D5').value).toBe(1);
  });

  it('builds the V3 outstanding-days sheet with NEW FILES and GRAND TOTAL', async () => {
    const data = aggregateOutstandingDays([file()], 'branch', new Date(Date.UTC(2026, 10, 30)), null);
    const workbook = await load(await buildOutstandingDaysWorkbook(data));
    const sheet = workbook.getWorksheet('Outstanding By Days (Branch)');
    expect(sheet?.getCell('A1').value).toContain('OUTSTANDING BY DAYS - BRANCH - AS OF 30/11/2026');
    expect(sheet?.getCell('A2').fill).toMatchObject({ fgColor: { argb: 'FF002060' } });
    expect(sheet?.getCell('A3').value).toBe('KL');
    expect(sheet?.getCell('A5').value).toBe('TOTAL');
    expect(sheet?.getCell('F6').value).toBe('NEW FILES');
    expect(sheet?.getCell('F7').value).toBe('GRAND TOTAL');
  });
});

describe('ratio calculator and compliance table', () => {
  it('builds one V3 worksheet per insurer', async () => {
    const data = buildRatioCalculatorData([file()], rules, '2026-11');
    const workbook = await load(await buildRatioCalculatorWorkbook(data));
    const sheet = workbook.getWorksheet('Etiqa');
    expect(sheet?.getCell('A1').value).toBe('ETIQA');
    expect(sheet?.getCell('A3').value).toBe('TOTAL RATIO PERCENTAGE: 0.00%');
    expect(sheet?.getCell('A4').value).toBe('NO');
    expect(sheet?.getCell('A4').fill).toMatchObject({ fgColor: { argb: 'FF76933C' } });
    expect(sheet?.getCell('B5').value).toBe('ABC123');
    expect(sheet?.getCell('F5').value).toBe('1,234.50');
    expect(sheet?.getCell('I5').value).toBe('20');
    expect(sheet?.getColumn(1).width).toBe(6);
  });

  it('builds the V3 compliance matrix', async () => {
    const data = buildComplianceTableData([file()], rules, {
      month: '2026-11',
      insurerName: 'Etiqa',
      departmentName: 'Motor',
      className: 'ODI',
      branches: [{ id: 2n, code: 'KL', name: 'Kuala Lumpur' }],
    });
    const workbook = await load(await buildComplianceTableWorkbook(data));
    const sheet = workbook.getWorksheet('Compliance Table');
    expect(sheet?.getCell('A1').value).toBe('ETIQA - COMPLIANCE RATIO - NOVEMBER 2026');
    expect(sheet?.getCell('A3').value).toContain('MOTOR - ODI ASSIGNMENT COMPLIANCE RATIO');
    expect(sheet?.getCell('B4').value).toBe('KL');
    expect(sheet?.getCell('C4').value).toBe('TOTAL');
    expect(sheet?.getCell('A5').value).toBe('Complied');
    expect(sheet?.getCell('B5').value).toBe(1);
    expect(sheet?.getCell('A9').value).toBe('TAT - MOTOR - ODI - 30 DAYS');
  });
});

describe('outstanding master and closed-by sheets', () => {
  it('builds the V3 master list and highlights an overdue file', async () => {
    const data = buildOutstandingMasterData([file()], rules, new Date(Date.UTC(2026, 11, 15)));
    const workbook = await load(await buildOutstandingMasterWorkbook(data));
    const sheet = workbook.getWorksheet('Outstanding Master List');
    expect(sheet?.getCell('A1').value).toContain('OUTSTANDING ASSIGNMENT');
    expect(sheet?.getCell('A2').value).toBe('NO');
    expect(sheet?.getCell('B3').value).toBe('ABC123');
    expect(sheet?.getCell('D3').value).toBe(44);
    expect(sheet?.getCell('D3').fill).toMatchObject({ fgColor: { argb: 'FFFF0000' } });
    expect(sheet?.getColumn(6).width).toBe(26);
  });

  it('builds the V3 closed-by-adjuster sheet and filename', async () => {
    const data = buildClosedByData([file()], 'adjuster', rules, 'Month: 2026-11');
    const workbook = await load(await buildClosedByWorkbook(data));
    const sheet = workbook.getWorksheet('Closed By Adjuster');
    expect(sheet?.getCell('A1').value).toContain('ASSIGNMENTS CLOSED BY ADJUSTER');
    expect(sheet?.getCell('A2').value).toBe('NO');
    expect(sheet?.getCell('I3').value).toBe('raja');
    expect(sheet?.getCell('M3').value).toBe('21/11/2026');
    expect(closedByFileName(data, 5)).toBe('ClosedByAdjuster_5_2026-11.xlsx');
  });

  it('builds the V3 outstanding-by-adjuster sheet with the criteria row', async () => {
    const data = aggregateOutstandingSummary([file()], 'insurer', rules, new Date(Date.UTC(2026, 10, 30)), '2026-11');
    const asOf = new Date(Date.UTC(2026, 10, 30));
    const criteria = outstandingByAdjusterCriteria({
      adjusterName: 'raja',
      departmentName: 'Motor',
      classificationName: 'ODI',
      asOf,
    });
    const workbook = await load(await buildOutstandingByAdjusterWorkbook(data, criteria, asOf));
    const sheet = workbook.getWorksheet('Outstanding (Insurer)');
    expect(sheet?.getCell('A1').value).toContain('AS OF 30 November 2026');
    expect(sheet?.getCell('A2').value).toBe('Outstanding Assignment for "raja" in "Motor" (ODI) until "30/11/2026"');
    expect(sheet?.getCell('A3').value).toBe('INSURER');
    expect(sheet?.getCell('A4').value).toBe('ETIQA');
  });

  it('builds the V3 received-by-insurer sheet', async () => {
    const range = { start: new Date(Date.UTC(2026, 10, 1)), end: new Date(Date.UTC(2026, 10, 30)) };
    const data = buildReceivedData([file()], range, null);
    const workbook = await load(await buildReceivedWorkbook(data));
    const sheet = workbook.getWorksheet('Received (Insurer)');
    expect(sheet?.getCell('A1').value).toBe('RECEIVED ASSIGNMENT SUMMARY (01/11/2026 to 30/11/2026) - BY INSURER');
    expect(sheet?.getCell('A1').fill).toMatchObject({ fgColor: { argb: 'FF76933C' } });
    expect(sheet?.getCell('A3').value).toBe('NO.');
    expect(sheet?.getCell('B4').value).toBe('ETIQA');
    expect(sheet?.getCell('B5').value).toBe('ETIQA (Motor - ODI)');
    expect(sheet?.getCell('C6').value).toBe(1);
  });
});

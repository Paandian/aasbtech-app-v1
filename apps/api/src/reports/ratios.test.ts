import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';

import { aggregateRatio, buildRatioWorkbook, ratioFileName, ratioTotal } from './ratios.js';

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
    id: 1n,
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
    invoiced_at: null,
    claim_no: 'C1',
    vehicle_no: 'ABC1',
    invoice_total: 100,
    adjuster_id: 5n,
    adjuster_name: 'raja',
    clerk_id: 6n,
    clerk_name: 'clerk',
    investigation_completed_at: null,
    assigned_at: new Date(Date.UTC(2026, 10, 1)),
    ...overrides,
  };
}

describe('aggregateRatio', () => {
  it('uses the V3 exact TAT rule and treats a missing rule as compliant', () => {
    const data = aggregateRatio(
      [
        file(),
        file({
          id: 2n,
          closed_at: new Date(Date.UTC(2026, 10, 21)),
          received_at: new Date(Date.UTC(2026, 9, 1)),
          assigned_at: new Date(Date.UTC(2026, 9, 1)),
        }),
        file({ id: 3n, insurer_id: 99n, insurer_name: 'Unknown TAT' }),
        file({ id: 4n, received_at: null, assigned_at: null }),
      ],
      'insurer',
      rules,
      '2026-11',
    );

    expect(data.rows[0]).toMatchObject({
      label: 'Etiqa',
      complied: 1,
      notComplied: 2,
      total: 3,
      percent: '33.33',
      isSummary: true,
    });
    expect(data.rows[1]).toMatchObject({ label: 'Etiqa - Motor - ODI', complied: 1, notComplied: 2, total: 3 });
    expect(data.rows[2]).toMatchObject({ label: 'Unknown TAT', complied: 1, total: 1 });
    expect(ratioTotal(data)).toEqual({ complied: 2, notComplied: 2, total: 4, percent: '50.00' });
  });
});

describe('buildRatioWorkbook', () => {
  it('reproduces the V3 Compliance Ratio workbook', async () => {
    const data = aggregateRatio(
      [file(), file({ id: 2n, closed_at: new Date(Date.UTC(2026, 11, 5)) })],
      'insurer',
      rules,
      '2026-11',
    );
    const buffer = await buildRatioWorkbook(data);
    const workbook = new ExcelJS.Workbook();
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    await workbook.xlsx.load(arrayBuffer);
    const sheet = workbook.getWorksheet('Sheet1');
    expect(sheet).toBeDefined();
    if (!sheet) return;

    expect(sheet.getCell('A1').value).toBe('COMPLIANCE RATIO BY INSURER - BASED ON CLOSED FILES');
    expect(sheet.getCell('A1').fill).toMatchObject({ fgColor: { argb: 'FF92D050' } });
    expect(sheet.getCell('A2').value).toBe('INSURER');
    expect(sheet.getCell('E2').value).toBe('COMPLIED (%)');
    expect(sheet.getCell('A2').fill).toMatchObject({ fgColor: { argb: 'FFEDEDED' } });
    expect(sheet.getCell('A3').value).toBe('Etiqa');
    expect(sheet.getCell('B3').value).toBe(1);
    expect(sheet.getCell('C3').value).toBe(1);
    expect(sheet.getCell('C3').font).toMatchObject({ color: { argb: 'FFFF0000' } });
    expect(sheet.getCell('E3').value).toBe('50.00');
    expect(sheet.getCell('A5').value).toBe('TOTAL');
    expect(sheet.getCell('D5').value).toBe(2);
    expect(sheet.getColumn(1).width).toBe(28);
    expect(ratioFileName(data)).toBe('ComplianceRatio_InsurerDept_OK.xlsx');
  });
});

import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';

import { aggregateClosedFiles, buildClosedFilesWorkbook, closedFilesFileName } from './closed-files.js';

import type { ClosedFilesSource } from './closed-files.js';

const meta = { month: '2026-11', departmentName: 'Motor', classificationName: 'All Classifications' };

function source(days: number, branch = 'Kuala Lumpur'): ClosedFilesSource {
  const closed = new Date(Date.UTC(2026, 10, 20));
  return {
    branch_name: branch,
    received_at: new Date(closed.getTime() - days * 24 * 60 * 60 * 1000),
    insurer_assigned_at: null,
    closed_at: closed,
  };
}

describe('aggregateClosedFiles', () => {
  it('uses the V3 day buckets and sorts branches by name', () => {
    const data = aggregateClosedFiles(
      [
        source(10, 'Penang'),
        source(29, 'Kuala Lumpur'),
        source(30, 'Kuala Lumpur'),
        source(44, 'Kuala Lumpur'),
        source(45, 'Kuala Lumpur'),
        source(59, 'Kuala Lumpur'),
        source(60, 'Kuala Lumpur'),
        source(89, 'Kuala Lumpur'),
        source(90, 'Kuala Lumpur'),
        source(120, 'Kuala Lumpur'),
      ],
      meta,
    );

    expect(data.rows.map((row) => row.branch)).toEqual(['Kuala Lumpur', 'Penang']);
    expect(data.rows[0]).toEqual({
      branch: 'Kuala Lumpur',
      below30: 1,
      above30: 2,
      above45: 2,
      above60: 2,
      above90: 2,
      total: 9,
    });
    expect(data.totals).toEqual({
      below30: 2,
      above30: 2,
      above45: 2,
      above60: 2,
      above90: 2,
      total: 10,
    });
  });
});

describe('buildClosedFilesWorkbook', () => {
  it('reproduces the V3 Closed Files by Department sheet', async () => {
    const data = aggregateClosedFiles([source(10, 'Kuala Lumpur'), source(100, 'Penang')], meta);
    const buffer = await buildClosedFilesWorkbook(data);
    const workbook = new ExcelJS.Workbook();
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    await workbook.xlsx.load(arrayBuffer);

    const sheet = workbook.getWorksheet('Compliance Report');
    expect(sheet).toBeDefined();
    if (!sheet) return;

    expect(sheet.getCell('A1').value).toBe('MOTOR CLOSED FILES - NOVEMBER 2026 (All Classifications)');
    expect(sheet.getCell('A1').fill).toMatchObject({ fgColor: { argb: 'FFE2EFDA' } });
    expect(sheet.getRow(1).height).toBeCloseTo(41.25);

    expect(sheet.getCell('A2').value).toBe('BRANCH');
    expect(sheet.getCell('G2').value).toBe('TOTAL');
    expect(sheet.getCell('B2').fill).toMatchObject({ fgColor: { argb: 'FF548235' } });
    expect(sheet.getRow(2).height).toBe(42);

    expect(sheet.getCell('A3').value).toBe('KUALA LUMPUR');
    expect(sheet.getCell('B3').value).toBe(1);
    expect(sheet.getCell('G3').value).toBe(1);
    expect(sheet.getCell('A4').value).toBe('PENANG');
    expect(sheet.getCell('F4').value).toBe(1);

    // V3's TOTAL row stores counts as text.
    expect(sheet.getCell('A5').value).toBe('TOTAL');
    expect(sheet.getCell('B5').value).toBe('1');
    expect(sheet.getCell('G5').value).toBe('2');
    expect(sheet.getCell('G6').value).toBe(2);
    expect(sheet.getRow(6).height).toBeCloseTo(47.25);
    expect(sheet.getCell('D6').value).toBe('GRAND TOTAL');
    expect(sheet.getCell('D6').fill).toMatchObject({ fgColor: { argb: 'FF70AD47' } });

    expect(sheet.getColumn(1).width).toBe(22);
    expect(sheet.getColumn(7).width).toBe(18);
    expect(closedFilesFileName(data)).toBe('Motor_ClosedFiles_202611.xlsx');
  });

  it('writes the V3 merged no-data message when there are no rows', async () => {
    const data = aggregateClosedFiles([], meta);
    const buffer = await buildClosedFilesWorkbook(data);
    const workbook = new ExcelJS.Workbook();
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    await workbook.xlsx.load(arrayBuffer);
    const sheet = workbook.getWorksheet('Compliance Report');
    expect(sheet?.getCell('A3').value).toBe('No data found for the selected filters.');
    expect(sheet?.getCell('A3').font).toMatchObject({ italic: true });
  });
});

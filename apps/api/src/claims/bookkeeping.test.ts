import { describe, expect, it } from 'vitest';

import {
  bookkeepingCsv,
  bookkeepingFileName,
  bookkeepingStatusText,
  buildBookkeepingReport,
} from './bookkeeping-report.js';
import { bookkeepingTotals } from './bookkeeping.js';

import type { ClaimBookkeepingRow } from '@aasb/contracts';

function row(overrides: Partial<ClaimBookkeepingRow> = {}): ClaimBookkeepingRow {
  return {
    id: 1,
    month: '2026-10',
    adjuster_id: 5,
    adjuster_name: 'Adjuster Vincent',
    branch_id: 2,
    branch_name: 'Takaful',
    status: 'PAID',
    claim_total: '100.00',
    amount_payable: '100.00',
    paid_amount: '100.00',
    receipt_no: 'RCP-2026-00001',
    paid_at: '2026-11-20T00:00:00.000Z',
    payment_proof: true,
    ...overrides,
  };
}

describe('claims bookkeeping', () => {
  it('sums claim, paid and outstanding amounts', () => {
    const totals = bookkeepingTotals([
      row(),
      row({
        id: 2,
        status: 'PENDING',
        claim_total: '200.00',
        amount_payable: '200.00',
        paid_amount: '0.00',
        receipt_no: null,
        paid_at: null,
        payment_proof: false,
      }),
      row({
        id: 3,
        status: 'PAYROLL_MANAGER_REVIEW',
        claim_total: '300.00',
        amount_payable: '300.00',
        paid_amount: '100.00',
        receipt_no: null,
        paid_at: null,
      }),
    ]);
    expect(totals).toEqual({ claim_total: '600.00', paid_total: '200.00', outstanding_total: '400.00' });
  });

  it('writes a CSV with headers, quoted names and a total row', () => {
    const csv = bookkeepingCsv([row({ branch_name: 'Kuala Lumpur, HQ' })], bookkeepingTotals([row()]));
    expect(csv.split('\r\n')[0]).toContain('Invoice month,Adjuster,Branch');
    expect(csv).toContain('"Kuala Lumpur, HQ"');
    expect(csv.split('\r\n').at(-1)).toContain('TOTAL');
  });

  it('renders the bookkeeping PDF', async () => {
    const pdf = await buildBookkeepingReport({
      tenantName: 'Associated Adjusters Sdn Bhd',
      rows: [row()],
      totals: bookkeepingTotals([row()]),
      filterLine: 'View: All    Invoice month: All',
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.byteLength).toBeGreaterThan(1000);
  });

  it('uses a readable status and a stable file name', () => {
    expect(bookkeepingStatusText('PAYROLL_MANAGER_REVIEW')).toBe('Payroll manager review');
    expect(bookkeepingFileName('2026-01', '2026-10', 'csv')).toBe('Claims_Bookkeeping_2026-01_2026-10.csv');
  });
});

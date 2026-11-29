import { describe, expect, it } from 'vitest';

import {
  claimEventDetail,
  claimEventLabel,
  claimLineType,
  claimMonthLabel,
  claimStatusLabel,
  claimStatusTone,
  sortClaimLinesByInvoice,
  sumClaimAmounts,
} from './claims';

describe('claim labels', () => {
  it('uses a readable status label and tone', () => {
    expect(claimStatusLabel('PAYROLL_CLERK_REVIEW')).toBe('Payroll clerk review');
    expect(claimStatusTone('PAYROLL_CLERK_REVIEW')).toBe('review');
    expect(claimStatusTone('PAID')).toBe('paid');
    expect(claimStatusTone('QUERIED')).toBe('attention');
  });

  it('formats an invoice month without a timezone shift', () => {
    expect(claimMonthLabel('2026-11')).toBe('November 2026');
    expect(claimMonthLabel('2027-01')).toBe('January 2027');
  });

  it('describes a status event with its direction and comment', () => {
    expect(claimEventLabel('CLAIM_STATUS_CHANGED')).toBe('Status changed');
    expect(claimEventDetail({ from: 'DRAFT', to: 'MANAGER_REVIEW' })).toBe('Draft → Manager review');
    expect(claimEventDetail({ from: 'MANAGER_REVIEW', to: 'QUERIED', comment: 'Receipt missing' })).toBe(
      'Manager review → Queried · Receipt missing',
    );
  });

  it('summarises a section edit', () => {
    expect(claimEventLabel('CLAIM_SECTION_C_UPDATED')).toBe('Section C updated');
    expect(claimEventLabel('CLAIM_UNLOCKED')).toBe('Unlocked for correction');
    expect(claimEventLabel('CLAIM_RESUBMITTED')).toBe('Correction resubmitted');
    expect(claimEventLabel('CLAIM_MESSAGE_SENT')).toBe('Correction message sent');
    expect(claimEventLabel('CLAIM_HOLD_SET')).toBe('Claim placed on hold');
    expect(claimEventLabel('CLAIM_HOLD_RELEASED')).toBe('Claim hold released');
    expect(claimEventLabel('CLAIM_LINES_MOVED')).toBe('Lines moved to the active claim');
    expect(claimEventDetail({ count: 3, remaining: 1 })).toBe('3 lines · 1 remaining');
    expect(claimEventDetail({ rows: 2 })).toBe('2 rows');
  });

  it('sums the payable total with the travel advance already negative', () => {
    expect(
      sumClaimAmounts([
        { amount: '200.00' },
        { amount: '100.00' },
        { amount: '80.00' },
        { amount: '-400.00' },
        { amount: '47.00' },
      ]),
    ).toBe('27.00');
    expect(sumClaimAmounts([])).toBe('0.00');
  });

  it('orders claim lines by invoice and derives the V3 type', () => {
    const lines = [
      { invoice_no: 'INV IP10', claim_type: null, casefile_reference: 'AA/TPBI/ST/1/26/KL', label: null },
      { invoice_no: null, claim_type: null, casefile_reference: null, label: 'Manual' },
      { invoice_no: 'INV IP2', claim_type: 'TPBI/BR', casefile_reference: null, label: null },
    ];
    expect(sortClaimLinesByInvoice(lines).map((row) => row.invoice_no)).toEqual(['INV IP2', 'INV IP10', null]);
    const [first, second, third] = lines;
    if (!first || !second || !third) throw new Error('fixture lines are missing');
    expect(claimLineType(first)).toBe('TPBI/ST');
    expect(claimLineType(second)).toBe('Manual');
    expect(claimLineType(third)).toBe('TPBI/BR');
  });
});

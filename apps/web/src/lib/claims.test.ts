import { describe, expect, it } from 'vitest';

import { claimEventDetail, claimEventLabel, claimMonthLabel, claimStatusLabel, claimStatusTone } from './claims';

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
});

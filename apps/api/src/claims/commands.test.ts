import { describe, expect, it } from 'vitest';

import { normalizeSectionCAmount, planClaimTransition } from './commands.js';

import type { ClaimGroupStatus } from '@aasb/contracts';

function group(status: ClaimGroupStatus, correction = false, returnedFrom: string | null = null) {
  return { status, correction_open: correction, returned_from: returnedFrom };
}

describe('claim transition plan', () => {
  it('opens a correction when a reviewer requests one', () => {
    expect(planClaimTransition(group('MANAGER_REVIEW'), 'DRAFT')).toMatchObject({
      target: 'DRAFT',
      openingCorrection: true,
      resubmittingCorrection: false,
    });
    expect(planClaimTransition(group('PAYROLL_CLERK_REVIEW'), 'DRAFT')).toMatchObject({
      target: 'DRAFT',
      openingCorrection: true,
    });
  });

  it('returns a corrected draft to the stage that asked for it', () => {
    expect(planClaimTransition(group('DRAFT', true, 'PAYROLL_CLERK_REVIEW'), 'MANAGER_REVIEW')).toMatchObject({
      target: 'PAYROLL_CLERK_REVIEW',
      openingCorrection: false,
      resubmittingCorrection: true,
    });
    expect(planClaimTransition(group('DRAFT', true, 'MANAGER_REVIEW'), 'MANAGER_REVIEW')).toMatchObject({
      target: 'MANAGER_REVIEW',
      resubmittingCorrection: true,
    });
  });

  it('treats a normal draft submit as a new submission', () => {
    expect(planClaimTransition(group('DRAFT'), 'MANAGER_REVIEW')).toMatchObject({
      target: 'MANAGER_REVIEW',
      openingCorrection: false,
      resubmittingCorrection: false,
    });
  });

  it('ignores a stale return stage when no correction is open', () => {
    expect(planClaimTransition(group('DRAFT', false, 'PAYROLL_CLERK_REVIEW'), 'MANAGER_REVIEW')).toMatchObject({
      target: 'MANAGER_REVIEW',
      resubmittingCorrection: false,
    });
  });
});

describe('normalizeSectionCAmount', () => {
  it('multiplies the accommodation nightly rate by the days', () => {
    expect(normalizeSectionCAmount({ line_type: 'ACCOMODATION', amount: '0.00', rate: '80.00', days: '3' })).toBe(
      '240.00',
    );
  });

  it('keeps the ordinary amount when rate or days are missing', () => {
    expect(normalizeSectionCAmount({ line_type: 'ACCOMODATION', amount: '150.00', rate: '', days: '3' })).toBe(
      '150.00',
    );
  });

  it('stores a travel advance as a negative amount', () => {
    expect(normalizeSectionCAmount({ line_type: 'ADVANCE', amount: '120.00' })).toBe('-120.00');
    expect(normalizeSectionCAmount({ line_type: 'HANDPHONE', amount: '50.00' })).toBe('50.00');
  });
});

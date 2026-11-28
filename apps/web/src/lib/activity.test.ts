import { describe, expect, it } from 'vitest';

import { activityDetail, activityLabel } from './activity';

import type { CasefileActivity } from '@aasb/contracts';

function event(overrides: Partial<CasefileActivity> = {}): CasefileActivity {
  return {
    id: 1,
    event_code: 'APPROVED',
    phase_from: null,
    phase_to: null,
    state_from: null,
    state_to: null,
    actor_user_id: 5,
    actor_name: 'Manager',
    source: 'API',
    payload: null,
    occurred_at: '2026-01-02T03:04:05.000Z',
    ...overrides,
  };
}

describe('activityLabel', () => {
  it('uses the human label for known codes', () => {
    expect(activityLabel('APPROVED')).toBe('Report approved');
    expect(activityLabel('COMMENT_ADDED')).toBe('Comment added');
  });

  it('humanises an unknown code instead of showing the raw enum', () => {
    expect(activityLabel('SOMETHING_NEW')).toBe('Something new');
  });
});

describe('activityDetail', () => {
  it('lists the changed fields for a casefile edit', () => {
    expect(
      activityDetail(
        event({
          event_code: 'CASE_EDITED',
          payload: { fields: ['insured_name', 'claim_no'] },
        }),
      ),
    ).toBe('Changed: insured_name, claim_no');
  });

  it('names the person for an NRIC reveal without exposing the number', () => {
    expect(activityLabel('NRIC_REVEALED')).toBe('NRIC revealed');
    expect(
      activityDetail(
        event({
          event_code: 'NRIC_REVEALED',
          payload: { field: 'driver' },
        }),
      ),
    ).toBe('Driver');
  });

  it('returns null when the label already carries the detail', () => {
    expect(activityDetail(event())).toBeNull();
  });
});

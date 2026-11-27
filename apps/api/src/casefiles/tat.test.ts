import { describe, expect, it } from 'vitest';

import { tatFor, type TatRule } from './tat.js';

const rule: TatRule = {
  insurer_id: 9n,
  file_classification_id: 2n,
  alert_days: 30,
  max_days: 45,
  effective_from: new Date('2026-01-01T00:00:00.000Z'),
  effective_to: null,
};

function file(overrides: Partial<Parameters<typeof tatFor>[0]> = {}): Parameters<typeof tatFor>[0] {
  return {
    insurer_id: 9n,
    file_classification_id: 2n,
    received_at: new Date('2026-01-01T00:00:00.000Z'),
    insurer_assigned_at: null,
    created_at: new Date('2026-01-01T00:00:00.000Z'),
    closed_at: null,
    cancelled_at: null,
    ...overrides,
  };
}

describe('tatFor', () => {
  it('counts whole Kuala Lumpur calendar days from the received date', () => {
    const now = new Date('2026-02-15T04:00:00.000Z');
    expect(tatFor(file(), [rule], now)).toEqual({
      days_open: 45,
      tat_alert_days: 30,
      tat_max_days: 45,
      tat_state: 'overdue',
    });
  });

  it('uses the insurer and classification effective rule', () => {
    const now = new Date('2026-01-10T00:00:00.000Z');
    expect(tatFor(file(), [rule], now).tat_max_days).toBe(45);
    expect(tatFor(file({ insurer_id: 10n }), [rule], now).tat_state).toBe('none');
    expect(tatFor(file({ file_classification_id: 3n }), [rule], now).tat_state).toBe('none');
  });

  it('is never due when the insurer x classification has no threshold', () => {
    const result = tatFor(file(), [], new Date('2050-01-01T00:00:00.000Z'));
    expect(result.days_open).toBeGreaterThan(8_000);
    expect(result.tat_state).toBe('none');
    expect(result.tat_max_days).toBeNull();
  });

  it('does not apply a rule that starts after the file was received', () => {
    const later: TatRule = { ...rule, effective_from: new Date('2026-02-01T00:00:00.000Z') };
    const result = tatFor(file(), [later], new Date('2026-02-10T00:00:00.000Z'));
    expect(result.tat_state).toBe('none');
    expect(result.tat_max_days).toBeNull();
  });

  it('does not apply a rule whose window had already closed when the file arrived', () => {
    const closed: TatRule = { ...rule, effective_to: new Date('2026-01-05T00:00:00.000Z') };
    const result = tatFor(
      file({ received_at: new Date('2026-01-10T00:00:00.000Z') }),
      [closed],
      new Date('2026-02-10T00:00:00.000Z'),
    );
    expect(result.tat_state).toBe('none');
  });

  it('marks the alert band before the maximum', () => {
    const now = new Date('2026-02-05T00:00:00.000Z');
    expect(tatFor(file(), [rule], now).tat_state).toBe('alert');
  });

  it('stops counting when the file was closed', () => {
    const result = tatFor(
      file({ closed_at: new Date('2026-01-11T00:00:00.000Z') }),
      [rule],
      new Date('2026-03-01T00:00:00.000Z'),
    );
    expect(result.days_open).toBe(10);
    expect(result.tat_state).toBe('ok');
  });

  it('stops counting when the file was cancelled', () => {
    const result = tatFor(
      file({ cancelled_at: new Date('2026-01-11T00:00:00.000Z') }),
      [rule],
      new Date('2026-03-01T00:00:00.000Z'),
    );
    expect(result.days_open).toBe(10);
    expect(result.tat_state).toBe('ok');
  });

  it('falls back to the insurer assignment date, then creation', () => {
    const result = tatFor(
      file({ received_at: null, insurer_assigned_at: new Date('2026-01-11T00:00:00.000Z') }),
      [rule],
      new Date('2026-01-21T00:00:00.000Z'),
    );
    expect(result.days_open).toBe(10);

    const created = tatFor(
      file({ received_at: null, insurer_assigned_at: null, created_at: new Date('2026-01-11T00:00:00.000Z') }),
      [rule],
      new Date('2026-01-21T00:00:00.000Z'),
    );
    expect(created.days_open).toBe(10);
  });

  it('never returns negative days', () => {
    const result = tatFor(file(), [rule], new Date('2025-12-31T00:00:00.000Z'));
    expect(result.days_open).toBe(0);
  });
});

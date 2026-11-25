import { describe, expect, it } from 'vitest';

import { formatBusinessDate, formatMoney, formatQuantity, formatTimestamp, stageLabel, stageTone } from './format';

describe('formatBusinessDate', () => {
  it('formats a date by string, without time zone conversion', () => {
    expect(formatBusinessDate('2026-01-02')).toBe('2 Jan 2026');
    expect(formatBusinessDate('2024-12-31')).toBe('31 Dec 2024');
  });

  it('renders a missing date as an em dash', () => {
    expect(formatBusinessDate(null)).toBe('—');
  });
});

describe('formatMoney', () => {
  it('formats a decimal string with two places and thousands separators', () => {
    expect(formatMoney('1234.50')).toBe('RM 1,234.50');
    expect(formatMoney('0.00')).toBe('RM 0.00');
  });

  it('renders missing money as an em dash', () => {
    expect(formatMoney(null)).toBe('—');
  });
});

describe('formatTimestamp', () => {
  it('renders a UTC instant in Kuala Lumpur', () => {
    const value = formatTimestamp('2026-01-02T03:04:05.000Z');
    expect(value).toContain('Jan 2026');
    expect(value).toContain('11:04');
  });
});

describe('stageLabel and stageTone', () => {
  it('uses the legacy V3 label', () => {
    expect(stageLabel('INVE')).toBe('Under Investigation');
    expect(stageLabel('CANC')).toBe('Cancelled');
  });

  it('falls back to the code for an unknown stage', () => {
    expect(stageLabel('ZZZ')).toBe('ZZZ');
    expect(stageLabel(null)).toBe('—');
  });

  it('tone distinguishes open, hold, done and cancelled', () => {
    expect(stageTone('INVE')).toBe('open');
    expect(stageTone('HOLD')).toBe('hold');
    expect(stageTone('CLO')).toBe('done');
    expect(stageTone('CANC')).toBe('cancel');
  });
});

describe('formatQuantity', () => {
  it('groups thousands', () => {
    expect(formatQuantity(45626)).toBe('45,626');
  });
});

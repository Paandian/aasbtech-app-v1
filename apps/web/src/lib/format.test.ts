import { describe, expect, it } from 'vitest';

import {
  formatAmount,
  formatBusinessDate,
  formatBytes,
  formatMoment,
  formatMoney,
  formatQuantity,
  formatTimestamp,
  normalizeMoneyInput,
  stageLabel,
  stageShortLabel,
  stageTone,
} from './format';

describe('formatBusinessDate', () => {
  it('formats a date as DD/MM/YYYY by string, without time zone conversion', () => {
    expect(formatBusinessDate('2023-06-15')).toBe('15/06/2023');
    expect(formatBusinessDate('2024-12-31')).toBe('31/12/2024');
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

describe('formatAmount', () => {
  it('groups the decimal without the currency prefix', () => {
    expect(formatAmount('1234.50')).toBe('1,234.50');
    expect(formatAmount('0.00')).toBe('0.00');
    expect(formatAmount(null)).toBe('—');
  });
});

describe('normalizeMoneyInput', () => {
  it('adds two decimals to a plain amount and rejects invalid input', () => {
    expect(normalizeMoneyInput('1500')).toBe('1500.00');
    expect(normalizeMoneyInput(' 1500.5 ')).toBe('1500.50');
    expect(normalizeMoneyInput('0.00')).toBe('0.00');
    expect(normalizeMoneyInput('1,500')).toBeNull();
    expect(normalizeMoneyInput('abc')).toBeNull();
  });
});

describe('formatTimestamp', () => {
  it('renders a UTC instant as DD/MM/YYYY HH:mm in Kuala Lumpur', () => {
    expect(formatTimestamp('2026-01-02T03:04:05.000Z')).toBe('02/01/2026 11:04');
  });

  it('shifts the day correctly near midnight', () => {
    // 23:30 UTC on 1 Jan is 07:30 on 2 Jan in Kuala Lumpur.
    expect(formatTimestamp('2026-01-01T23:30:00.000Z')).toBe('02/01/2026 07:30');
  });
});

describe('stageLabel and stageTone', () => {
  it('uses the legacy V3 label', () => {
    expect(stageLabel('INVE')).toBe('Under Investigation');
    expect(stageLabel('CANC')).toBe('Cancelled');
  });

  it('offers a short label for the list column', () => {
    expect(stageShortLabel('INFI')).toBe('Invoicing');
    expect(stageShortLabel('PFORM')).toBe('Pending Format');
    expect(stageShortLabel(null)).toBe('—');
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

describe('formatBytes', () => {
  it('formats binary units without false precision', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(724992)).toBe('708 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('renders missing size as an em dash', () => {
    expect(formatBytes(null)).toBe('—');
  });
});

describe('formatMoment', () => {
  it('drops a midnight time so a migrated date reads as a date', () => {
    // 16:00Z is midnight in Kuala Lumpur.
    expect(formatMoment('2026-10-22T16:00:00.000Z')).toBe('23/10/2026');
  });

  it('keeps a real time', () => {
    expect(formatMoment('2026-10-23T01:30:00.000Z')).toBe('23/10/2026 09:30');
  });
});

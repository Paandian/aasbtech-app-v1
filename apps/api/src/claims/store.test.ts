import { describe, expect, it } from 'vitest';

import { claimViewMonth, currentInvoiceMonth } from './store.js';

describe('claimViewMonth', () => {
  it('uses the Kuala Lumpur month at the boundary', () => {
    expect(currentInvoiceMonth(new Date('2026-10-31T15:59:00.000Z'))).toBe('2026-10');
    expect(currentInvoiceMonth(new Date('2026-10-31T16:00:00.000Z'))).toBe('2026-11');
  });

  it('maps Active to last month, Current to this month and Pending to older', () => {
    const now = new Date('2026-11-28T04:00:00.000Z');
    expect(claimViewMonth('active', undefined, now)).toMatchObject({
      invoiceMonth: '2026-11',
      processingMonth: '2026-10',
      month: '2026-10',
    });
    expect(claimViewMonth('current', undefined, now)).toMatchObject({ month: '2026-11' });
    expect(claimViewMonth('pending', undefined, now)).toMatchObject({ month: { lt: '2026-10' } });
  });

  it('lets an explicit Month filter narrow the chosen view', () => {
    const now = new Date('2026-11-28T04:00:00.000Z');
    expect(claimViewMonth('active', '2026-09', now).month).toBeUndefined();
  });
});

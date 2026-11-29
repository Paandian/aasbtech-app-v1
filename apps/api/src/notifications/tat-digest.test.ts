import { describe, expect, it, vi } from 'vitest';

import { groupTatDigestSources, isTatDigestWindow, klDayRange, runTatDigestOnce } from './tat-digest.js';

import type { PrismaClient } from '../generated/prisma/client.js';

describe('TAT digest calendar', () => {
  it('starts after the first minute of the Kuala Lumpur day', () => {
    expect(isTatDigestWindow(new Date('2026-11-29T16:00:30.000Z'))).toBe(false);
    expect(isTatDigestWindow(new Date('2026-11-29T16:01:00.000Z'))).toBe(true);
    expect(isTatDigestWindow(new Date('2026-11-29T02:00:00.000Z'))).toBe(true);
  });

  it('maps one Kuala Lumpur day to the correct UTC window', () => {
    const { start, end } = klDayRange(new Date('2026-11-29T17:00:00.000Z'));
    expect(start.toISOString()).toBe('2026-11-29T16:00:00.000Z');
    expect(end.toISOString()).toBe('2026-11-30T16:00:00.000Z');
  });
});

describe('groupTatDigestSources', () => {
  const source = {
    casefileId: 10n,
    reference: 'AA/TPBI/BI/10/26/KL',
    daysOpen: 14,
    maxDays: 10,
    branchId: 2n,
    adjusterIds: [7n],
  };

  it('sends one digest per person and deduplicates a shared file', () => {
    const grouped = groupTatDigestSources([source], [{ id: 8n, branchIds: [2n] }]);
    expect([...grouped.keys()]).toEqual(['7', '8']);
    expect(grouped.get('7')?.files).toHaveLength(1);
    expect(grouped.get('8')?.files[0]?.reference).toBe('AA/TPBI/BI/10/26/KL');
  });

  it('sorts a person’s files by the longest overdue first', () => {
    const grouped = groupTatDigestSources(
      [
        { ...source, casefileId: 11n, reference: 'B', daysOpen: 12 },
        { ...source, casefileId: 12n, reference: 'A', daysOpen: 20 },
      ],
      [],
    );
    expect(grouped.get('7')?.files.map((file) => file.reference)).toEqual(['A', 'B']);
  });
});

function fakePrisma(options: { jobsOn?: boolean; notificationsOff?: boolean } = {}) {
  const createMany = vi.fn().mockResolvedValue({ count: 1 });
  const tx = {
    setting: { findFirst: vi.fn().mockResolvedValue(null) },
    user: { findUnique: vi.fn().mockResolvedValue({ email: 'person@example.test' }) },
    notification: { createMany },
  };
  const prisma = {
    setting: {
      findMany: vi.fn(({ where }: { where: { key: string } }) =>
        where.key === 'jobs.tat_alerts.enabled'
          ? options.jobsOn === false
            ? []
            : [{ tenant_id: 1n, value: true }]
          : options.notificationsOff
            ? [{ tenant_id: 1n, value: false }]
            : [{ tenant_id: 1n, value: true }],
      ),
    },
    tatThreshold: {
      findMany: vi.fn().mockResolvedValue([
        {
          insurer_id: 1n,
          file_classification_id: 1n,
          alert_days: 5,
          max_days: 10,
          effective_from: new Date('2020-01-01T00:00:00.000Z'),
          effective_to: null,
        },
      ]),
    },
    casefile: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 10n,
          claim_no: 'CLNO10',
          reference_no: null,
          branch_id: 2n,
          insurer_id: 1n,
          file_classification_id: 1n,
          received_at: new Date('2026-11-01T00:00:00.000Z'),
          insurer_assigned_at: null,
          created_at: new Date('2026-11-01T00:00:00.000Z'),
          closed_at: null,
          cancelled_at: null,
          assignments: [{ user_id: 7n }],
        },
      ]),
    },
    user: {
      findMany: vi.fn().mockResolvedValue([{ id: 8n, user_branches: [{ branch_id: 2n }] }]),
    },
    notification: { findMany: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
  } as unknown as PrismaClient;
  return { prisma, createMany };
}

describe('runTatDigestOnce', () => {
  it('does nothing while the TAT job switch is off', async () => {
    const { prisma, createMany } = fakePrisma({ jobsOn: false });
    const result = await runTatDigestOnce(prisma, new Date('2026-11-29T02:00:00.000Z'));
    expect(result.recipients).toBe(0);
    expect(createMany).not.toHaveBeenCalled();
  });

  it('does nothing while notifications are globally off', async () => {
    const { prisma, createMany } = fakePrisma({ notificationsOff: true });
    const result = await runTatDigestOnce(prisma, new Date('2026-11-29T02:00:00.000Z'));
    expect(result.recipients).toBe(0);
    expect(createMany).not.toHaveBeenCalled();
  });

  it('queues a digest for the adjuster and the branch manager', async () => {
    const { prisma, createMany } = fakePrisma();
    const result = await runTatDigestOnce(prisma, new Date('2026-11-29T02:00:00.000Z'));

    expect(result).toMatchObject({ tenants: 1, overdue: 1, recipients: 2 });
    expect(createMany).toHaveBeenCalledTimes(2);
    expect(createMany).toHaveBeenNthCalledWith(1, {
      data: [
        expect.objectContaining({
          channel: 'BELL',
          user_id: 7n,
          template_code: 'TAT_OVERDUE_DIGEST',
          payload: expect.objectContaining({ count: 1, date: '2026-11-29' }),
        }),
        expect.objectContaining({ channel: 'EMAIL', user_id: 7n, template_code: 'TAT_OVERDUE_DIGEST' }),
      ],
    });
    expect(createMany).toHaveBeenNthCalledWith(2, {
      data: [
        expect.objectContaining({ channel: 'BELL', user_id: 8n, template_code: 'TAT_OVERDUE_DIGEST' }),
        expect.objectContaining({ channel: 'EMAIL', user_id: 8n, template_code: 'TAT_OVERDUE_DIGEST' }),
      ],
    });
  });
});

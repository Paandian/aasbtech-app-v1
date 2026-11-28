import { describe, expect, it, vi } from 'vitest';

import { ensureCurrentMonthForecasts } from './forecast.js';

import type { PrismaClient } from '../generated/prisma/client.js';

function prismaFor(overrides: Record<string, unknown> = {}): {
  prisma: PrismaClient;
  create: ReturnType<typeof vi.fn>;
  event: ReturnType<typeof vi.fn>;
} {
  const create = vi.fn().mockResolvedValue({ id: 99n });
  const event = vi.fn().mockResolvedValue({});
  const prisma = {
    casefile: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { claim: { adjuster_id: 5n } },
          { claim: { adjuster_id: 5n } },
          { claim: { adjuster_id: 6n } },
          { claim: null },
        ]),
    },
    monthlyClaimGroup: {
      findMany: vi.fn().mockResolvedValue([{ adjuster_id: 5n }]),
      create,
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    userBranch: {
      findMany: vi.fn().mockResolvedValue([{ user_id: 6n, branch_id: 3n }]),
    },
    claimEvent: { create: event },
    ...overrides,
  } as unknown as PrismaClient;

  return { prisma, create, event };
}

describe('ensureCurrentMonthForecasts', () => {
  it('creates a PRE-DRAFT group only for adjusters with an invoice and no group', async () => {
    const { prisma, create, event } = prismaFor();

    await expect(ensureCurrentMonthForecasts(prisma, 1n, '2026-11')).resolves.toBe(1);

    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      data: {
        tenant_id: 1n,
        adjuster_id: 6n,
        month: '2026-11',
        processing_month: '2026-12',
        status: 'PRE-DRAFT',
        branch_id: 3n,
      },
      select: { id: true },
    });
    expect(event).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenant_id: 1n,
        group_id: 99n,
        event_code: 'FORECAST_CREATED',
        source: 'SYSTEM',
      }),
    });
  });

  it('repairs a current-month forecast that was activated with the wrong processing month', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const { prisma, event } = prismaFor({
      casefile: { findMany: vi.fn().mockResolvedValue([{ claim: { adjuster_id: 5n } }]) },
      monthlyClaimGroup: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 7n,
            adjuster_id: 5n,
            status: 'PAYROLL_MANAGER_REVIEW',
            processing_month: '2026-10',
            activated_at: new Date('2026-11-01T00:01:00+08:00'),
            submitted_at: new Date('2026-11-06T00:01:00+08:00'),
            stage_due_at: new Date('2026-11-13T00:01:00+08:00'),
            hold_until: null,
            correction_open: false,
            returned_from: null,
            return_reason: null,
            unlocked_by: null,
            unlocked_at: null,
            row_version: 4,
          },
        ]),
        create: vi.fn().mockResolvedValue({ id: 99n }),
        updateMany,
      },
    });

    await expect(ensureCurrentMonthForecasts(prisma, 1n, '2026-11')).resolves.toBe(0);

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 7n, status: 'PAYROLL_MANAGER_REVIEW', row_version: 4 },
      data: expect.objectContaining({
        status: 'PRE-DRAFT',
        processing_month: '2026-12',
        activated_at: null,
        stage_due_at: null,
        row_version: { increment: 1 },
      }),
    });
    expect(event).toHaveBeenCalledWith({
      data: expect.objectContaining({ event_code: 'FORECAST_REPAIRED', source: 'SYSTEM' }),
    });
  });

  it('is idempotent when every adjuster already has a group', async () => {
    const { prisma, create } = prismaFor({
      monthlyClaimGroup: {
        findMany: vi.fn().mockResolvedValue([{ adjuster_id: 5n }, { adjuster_id: 6n }]),
        create: vi.fn(),
      },
    });

    await expect(ensureCurrentMonthForecasts(prisma, 1n, '2026-11')).resolves.toBe(0);
    expect(create).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, vi } from 'vitest';

import { runClaimCalendarForTenant, loadClaimCalendarSettings } from './calendar.js';

import type { PrismaClient } from '../generated/prisma/client.js';

const NOW = new Date('2026-11-29T04:00:00.000Z');

function group(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 1n,
    tenant_id: 1n,
    month: '2026-10',
    processing_month: '2026-11',
    status: 'DRAFT',
    stage_due_at: new Date('2026-11-06T00:01:00+08:00'),
    hold_until: null,
    correction_open: false,
    returned_from: null,
    row_version: 1,
    ...overrides,
  };
}

function setup(rows: Array<Record<string, unknown>>, settings: Record<string, unknown> = {}) {
  const updates: Array<{ where: Record<string, unknown>; data: Record<string, unknown> }> = [];
  const events: Array<Record<string, unknown>> = [];
  const updateMany = vi.fn(async (input: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
    updates.push(input);
    return { count: 1 };
  });

  const prisma = {
    monthlyClaimGroup: { findMany: vi.fn().mockResolvedValue(rows), updateMany },
    setting: { findMany: vi.fn().mockResolvedValue(Object.entries(settings).map(([key, value]) => ({ key, value }))) },
    claimEvent: {
      create: vi.fn(async (input: { data: Record<string, unknown> }) => {
        events.push(input.data);
        return {};
      }),
    },
  } as unknown as PrismaClient;

  return { prisma, updates, events, updateMany };
}

describe('claim calendar', () => {
  it('derives the forward days from the lock and review days', async () => {
    const prisma = {
      setting: {
        findMany: vi.fn(async () => [
          { key: 'claims.adjuster_lock_day', value: 6 },
          { key: 'claims.manager_review_days', value: 5 },
          { key: 'claims.payroll_review_days', value: 4 },
          { key: 'claims.correction_hours', value: 24 },
        ]),
      },
    } as unknown as PrismaClient;

    await expect(loadClaimCalendarSettings(prisma, 1n)).resolves.toEqual({
      adjusterLockDay: 6,
      managerForwardDay: 11,
      payrollForwardDay: 15,
      correctionHours: 24,
      enabled: true,
    });
  });

  it('does nothing when jobs.claims.enabled is false', async () => {
    const { prisma, updates } = setup([group()], { 'jobs.claims.enabled': false });

    const result = await runClaimCalendarForTenant(prisma, 1n, NOW);

    expect(result).toMatchObject({ activated: 0, locked: 0, skipped: 1 });
    expect(updates).toHaveLength(0);
  });

  it('activates a due PRE-DRAFT and sets the day-6 deadline', async () => {
    const { prisma, updates, events } = setup([group({ status: 'PRE-DRAFT' })]);

    const result = await runClaimCalendarForTenant(prisma, 1n, NOW);

    expect(result.activated).toBe(1);
    expect(updates[0]?.data).toMatchObject({
      status: 'DRAFT',
      stage_due_at: new Date('2026-11-06T00:01:00+08:00'),
    });
    expect(events[0]).toMatchObject({ event_code: 'CLAIM_ACTIVATED', source: 'SYSTEM' });
  });

  it('never activates the current-month forecast before its processing month starts', async () => {
    const november = setup([group({ status: 'PRE-DRAFT', processing_month: '2026-12', stage_due_at: null })]);
    await expect(runClaimCalendarForTenant(november.prisma, 1n, NOW)).resolves.toMatchObject({
      activated: 0,
      deadlinesSet: 0,
    });
    expect(november.updates).toHaveLength(0);

    const december = setup([group({ status: 'PRE-DRAFT', processing_month: '2026-12', stage_due_at: null })]);
    await expect(
      runClaimCalendarForTenant(december.prisma, 1n, new Date('2026-12-01T00:02:00+08:00')),
    ).resolves.toMatchObject({ activated: 1 });
    expect(december.updates[0]?.data).toMatchObject({
      status: 'DRAFT',
      stage_due_at: new Date('2026-12-06T00:01:00+08:00'),
    });
  });

  it('derives next month for a manual PRE-DRAFT with no processing month', async () => {
    const { prisma, updates } = setup([
      group({ status: 'PRE-DRAFT', month: '2026-11', processing_month: null, stage_due_at: null }),
    ]);

    await expect(runClaimCalendarForTenant(prisma, 1n, NOW)).resolves.toMatchObject({ activated: 0 });
    expect(updates).toHaveLength(0);
  });

  it('locks a due DRAFT into manager review', async () => {
    const { prisma, updates, events } = setup([group()]);

    const result = await runClaimCalendarForTenant(prisma, 1n, NOW);

    expect(result.locked).toBe(1);
    expect(updates[0]?.data).toMatchObject({
      status: 'MANAGER_REVIEW',
      stage_due_at: new Date('2026-11-09T00:01:00+08:00'),
    });
    expect(events[0]).toMatchObject({ event_code: 'CLAIM_STATUS_CHANGED', source: 'SYSTEM' });
  });

  it('forwards manager review on day 9 and clerk review on day 13', async () => {
    const manager = setup([group({ status: 'MANAGER_REVIEW' })]);
    await expect(runClaimCalendarForTenant(manager.prisma, 1n, NOW)).resolves.toMatchObject({ managerForwarded: 1 });
    expect(manager.updates[0]?.data).toMatchObject({
      status: 'PAYROLL_CLERK_REVIEW',
      stage_due_at: new Date('2026-11-13T00:01:00+08:00'),
    });

    const clerk = setup([
      group({ status: 'PAYROLL_CLERK_REVIEW', stage_due_at: new Date('2026-11-13T00:01:00+08:00') }),
    ]);
    await expect(runClaimCalendarForTenant(clerk.prisma, 1n, NOW)).resolves.toMatchObject({ payrollForwarded: 1 });
    expect(clerk.updates[0]?.data).toMatchObject({ status: 'PAYROLL_MANAGER_REVIEW', stage_due_at: null });
  });

  it('sets a future deadline without forwarding and skips an open correction', async () => {
    const future = setup([
      group({ processing_month: '2026-12', stage_due_at: null }),
      group({
        id: 2n,
        correction_open: true,
        returned_from: 'PAYROLL_CLERK_REVIEW',
        stage_due_at: new Date('2026-11-30T00:01:00+08:00'),
      }),
    ]);
    const result = await runClaimCalendarForTenant(future.prisma, 1n, NOW);
    expect(result.deadlinesSet).toBe(1);
    expect(result.locked).toBe(0);
    expect(future.updates[0]?.data).toMatchObject({ stage_due_at: new Date('2026-12-06T00:01:00+08:00') });
  });

  it('returns an expired correction to the stage that asked for it', async () => {
    const { prisma, updates, events } = setup([
      group({
        correction_open: true,
        returned_from: 'PAYROLL_CLERK_REVIEW',
        stage_due_at: new Date('2026-11-28T00:01:00+08:00'),
      }),
    ]);

    const result = await runClaimCalendarForTenant(prisma, 1n, NOW);

    expect(result.locked).toBe(1);
    expect(updates[0]?.data).toMatchObject({
      status: 'PAYROLL_CLERK_REVIEW',
      correction_open: false,
      returned_from: null,
      stage_due_at: new Date('2026-11-30T04:00:00.000Z'),
    });
    expect(events[0]).toMatchObject({ event_code: 'CLAIM_CORRECTION_EXPIRED', source: 'SYSTEM' });
  });

  it('does not advance a historical migrated group that has no V4 deadline', async () => {
    const { prisma, updates } = setup([
      group({ month: '2024-01', processing_month: '2024-02', status: 'DRAFT', stage_due_at: null }),
    ]);

    const result = await runClaimCalendarForTenant(prisma, 1n, NOW);

    expect(result.skipped).toBe(1);
    expect(updates).toHaveLength(0);
  });

  it('does not write an event when the row version changed under it', async () => {
    const { prisma, updateMany, events } = setup([group()]);
    updateMany.mockResolvedValue({ count: 0 });

    const result = await runClaimCalendarForTenant(prisma, 1n, NOW);
    expect(result.skipped).toBe(1);
    expect(events).toHaveLength(0);
  });
});

import { describe, expect, it, vi } from 'vitest';

import { requeueStaleSending, retryDelayMs, runOutboxOnce } from './outbox.js';

import type { PrismaClient } from '../generated/prisma/client.js';
import type { ClaimedNotification } from './outbox.js';
import type { NotificationSender } from './sender.js';
import type { Logger } from 'pino';

const NOW = new Date('2026-11-24T10:00:00Z');
const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as unknown as Logger;

function notification(overrides: Partial<ClaimedNotification> = {}): ClaimedNotification {
  return {
    id: 1n,
    tenant_id: 1n,
    user_id: 7n,
    template_code: 'CASE_ASSIGNED',
    payload: { casefile_id: 42 },
    attempts: 1,
    user_email: 'manager@aasb.local',
    ...overrides,
  };
}

function fakePrisma() {
  const notificationUpdates: Array<Record<string, unknown>> = [];
  const jobRuns: Array<{
    id: bigint;
    created: Record<string, unknown>;
    updated: Record<string, unknown> | null;
  }> = [];

  const prisma = {
    notification: {
      update: vi.fn(async ({ where, data }: { where: { id: bigint }; data: Record<string, unknown> }) => {
        notificationUpdates.push({ id: where.id, ...data });
        return {};
      }),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    jobRun: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = BigInt(jobRuns.length + 1);
        jobRuns.push({ id, created: data, updated: null });
        return { id };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: bigint }; data: Record<string, unknown> }) => {
        const run = jobRuns.find((row) => row.id === where.id);
        if (run) run.updated = data;
        return {};
      }),
    },
  };

  return { prisma: prisma as unknown as PrismaClient, notificationUpdates, jobRuns };
}

function execute(prisma: PrismaClient, claimBatch: () => Promise<ClaimedNotification[]>, sender: NotificationSender) {
  return runOutboxOnce({ prisma, logger, sender, claimBatch, now: () => NOW, maxAttempts: 5 });
}

describe('retry backoff', () => {
  it('doubles from one minute and caps at an hour', () => {
    expect(retryDelayMs(1)).toBe(60_000);
    expect(retryDelayMs(2)).toBe(120_000);
    expect(retryDelayMs(3)).toBe(240_000);
    expect(retryDelayMs(12)).toBe(3_600_000);
  });
});

describe('outbox batch', () => {
  it('marks delivered rows SENT and records an OK job run', async () => {
    const { prisma, notificationUpdates, jobRuns } = fakePrisma();
    const sender: NotificationSender = { send: vi.fn(async () => undefined) };

    const result = await execute(prisma, async () => [notification()], sender);

    expect(result).toEqual({ claimed: 1, sent: 1, failed: 0 });
    expect(sender.send).toHaveBeenCalledTimes(1);
    expect(notificationUpdates).toEqual([{ id: 1n, status: 'SENT', sent_at: NOW, last_error: null }]);
    expect(jobRuns).toHaveLength(1);
    expect(jobRuns[0]?.created).toEqual({ job_code: 'outbox.email' });
    expect(jobRuns[0]?.updated).toMatchObject({
      status: 'OK',
      finished_at: NOW,
      stats: { claimed: 1, sent: 1, failed: 0 },
    });
  });

  it('marks a failed row FAILED, records the error and schedules a retry', async () => {
    const { prisma, notificationUpdates, jobRuns } = fakePrisma();
    const sender: NotificationSender = {
      send: vi.fn(async () => {
        throw new Error('smtp down');
      }),
    };

    const result = await execute(prisma, async () => [notification({ attempts: 2 })], sender);

    expect(result).toEqual({ claimed: 1, sent: 0, failed: 1 });
    expect(notificationUpdates[0]).toMatchObject({
      status: 'FAILED',
      last_error: 'smtp down',
      scheduled_at: new Date(NOW.getTime() + 120_000),
    });
    expect(jobRuns[0]?.updated).toMatchObject({
      status: 'FAILED',
      stats: { claimed: 1, sent: 0, failed: 1 },
    });
  });

  it('does not schedule another retry once the attempt budget is spent', async () => {
    const { prisma, notificationUpdates } = fakePrisma();
    const sender: NotificationSender = {
      send: vi.fn(async () => {
        throw new Error('still down');
      }),
    };

    await execute(prisma, async () => [notification({ attempts: 5 })], sender);

    expect(notificationUpdates[0]).not.toHaveProperty('scheduled_at');
    expect(notificationUpdates[0]).toMatchObject({ status: 'FAILED', last_error: 'still down' });
  });

  it('does nothing, not even a job run, for an empty batch', async () => {
    const { prisma, notificationUpdates, jobRuns } = fakePrisma();
    const sender: NotificationSender = { send: vi.fn(async () => undefined) };

    const result = await execute(prisma, async () => [], sender);

    expect(result).toEqual({ claimed: 0, sent: 0, failed: 0 });
    expect(notificationUpdates).toHaveLength(0);
    expect(jobRuns).toHaveLength(0);
  });

  it('keeps processing after an individual failure', async () => {
    const { prisma, notificationUpdates } = fakePrisma();
    const sender: NotificationSender = {
      send: vi.fn(async (item: ClaimedNotification) => {
        if (item.id === 1n) throw new Error('first failed');
      }),
    };

    const result = await execute(
      prisma,
      async () => [notification({ id: 1n }), notification({ id: 2n, attempts: 1 })],
      sender,
    );

    expect(result).toEqual({ claimed: 2, sent: 1, failed: 1 });
    expect(notificationUpdates.map((row) => row['status'])).toEqual(['FAILED', 'SENT']);
  });
});

describe('stale claims', () => {
  it('requeues rows left SENDING by a previous process', async () => {
    const updateMany = vi.fn(async () => ({ count: 2 }));
    const prisma = { notification: { updateMany } } as unknown as PrismaClient;

    await expect(requeueStaleSending(prisma, logger)).resolves.toBe(2);
    expect(updateMany).toHaveBeenCalledWith({
      where: { status: 'SENDING' },
      data: { status: 'QUEUED', last_error: 'requeued after worker restart' },
    });
  });
});

import { describe, expect, it, vi } from 'vitest';

import { createCasefileFraudService } from './fraud.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: ['casefile.read.all', 'casefile.fraud.flag'],
  branch_ids: [],
};

function fakePrisma(rowVersion = 5) {
  const createEvent = vi.fn();
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const tx = {
    casefile: {
      findFirst: vi.fn().mockResolvedValue({ id: 7n, fraud_status: 'GENUINE', row_version: rowVersion }),
      updateMany,
    },
    casefileEvent: { create: createEvent },
  };
  const prisma = {
    $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
  } as unknown as PrismaClient;
  return { prisma, tx, updateMany, createEvent };
}

describe('casefile fraud status', () => {
  it('derives the flag and records the from/to remark event', async () => {
    const { prisma, updateMany, createEvent } = fakePrisma();
    const service = createCasefileFraudService(prisma);

    const result = await service.change(
      auth,
      7n,
      { status: 'SUSPECTED_FRAUD', remark: 'Invoice altered', expected_version: 5 },
      'request-1',
    );

    expect(result).toMatchObject({
      id: 7,
      fraud_status: 'SUSPECTED_FRAUD',
      fraud_status_label: 'Suspected Fraud',
      row_version: 6,
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 7n, tenant_id: 1n, deleted_at: null, row_version: 5 },
      data: {
        fraud_status: 'SUSPECTED_FRAUD',
        is_flagged: true,
        flag_reason: 'Invoice altered',
        row_version: { increment: 1 },
      },
    });
    expect(createEvent).toHaveBeenCalledWith({
      data: expect.objectContaining({
        event_code: 'CASEFILE_FRAUD_STATUS_CHANGED',
        actor_user_id: 5n,
        correlation_id: 'request-1',
        payload: { from: 'GENUINE', to: 'SUSPECTED_FRAUD', remark: 'Invoice altered' },
      }),
    });
  });

  it('clears the flag and remark when the file returns to Genuine', async () => {
    const { prisma, updateMany } = fakePrisma();
    const service = createCasefileFraudService(prisma);

    await service.change(auth, 7n, { status: 'GENUINE', remark: 'Reviewed', expected_version: 5 }, 'request-2');

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ fraud_status: 'GENUINE', is_flagged: false, flag_reason: null }),
      }),
    );
  });

  it('refuses a stale version before writing', async () => {
    const { prisma, updateMany } = fakePrisma();
    const service = createCasefileFraudService(prisma);

    await expect(
      service.change(auth, 7n, { status: 'FRAUD', remark: 'Confirmed', expected_version: 4 }, 'request-3'),
    ).rejects.toThrow(/changed since you loaded/i);
    expect(updateMany).not.toHaveBeenCalled();
  });
});

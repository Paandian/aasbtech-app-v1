import { describe, expect, it, vi } from 'vitest';

import { queueUserNotification } from './queue.js';

import type { Prisma } from '../generated/prisma/client.js';

function fakeTx(email: string | null, enabled: unknown = undefined) {
  const createMany = vi.fn().mockResolvedValue({ count: 1 });
  const tx = {
    setting: { findFirst: vi.fn().mockResolvedValue(enabled === undefined ? null : { value: enabled }) },
    user: { findUnique: vi.fn().mockResolvedValue({ email }) },
    notification: { createMany },
  } as unknown as Prisma.TransactionClient;
  return { tx, createMany };
}

describe('queueUserNotification', () => {
  it('queues a bell row and an email row when the user has an address', async () => {
    const { tx, createMany } = fakeTx('user@example.test');

    await queueUserNotification(tx, {
      tenantId: 1n,
      userId: 5n,
      templateCode: 'CLAIM_MESSAGE',
      payload: { body: 'Fix the receipt' },
    });

    expect(createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ channel: 'BELL', user_id: 5n, template_code: 'CLAIM_MESSAGE' }),
        expect.objectContaining({ channel: 'EMAIL', user_id: 5n, template_code: 'CLAIM_MESSAGE' }),
      ],
    });
  });

  it('skips the email row when the user has no address', async () => {
    const { tx, createMany } = fakeTx(null);

    await queueUserNotification(tx, { tenantId: 1n, userId: 5n, templateCode: 'CLAIM_MESSAGE', payload: {} });

    const rows = createMany.mock.calls[0]?.[0] as { data: Array<Record<string, unknown>> };
    expect(rows.data).toHaveLength(1);
    expect(rows.data[0]).toMatchObject({ channel: 'BELL' });
  });

  it('queues nothing when the tenant has switched notifications off', async () => {
    const { tx, createMany } = fakeTx('user@example.test', false);

    await queueUserNotification(tx, { tenantId: 1n, userId: 5n, templateCode: 'CLAIM_MESSAGE', payload: {} });

    expect(createMany).not.toHaveBeenCalled();
  });

  it('keeps the default on when the setting row is absent', async () => {
    const { tx, createMany } = fakeTx('user@example.test', null);

    await queueUserNotification(tx, { tenantId: 1n, userId: 5n, templateCode: 'CLAIM_MESSAGE', payload: {} });

    expect(createMany).toHaveBeenCalledOnce();
  });
});

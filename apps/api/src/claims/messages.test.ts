import { describe, expect, it, vi } from 'vitest';

import { createClaimMessage } from './messages.js';

import type { Prisma } from '../generated/prisma/client.js';

function draft(body = 'Receipt missing for file 192938.') {
  return {
    tenantId: 1n,
    groupId: 7n,
    groupMonth: '2026-10',
    fromUserId: 9n,
    toUserId: 5n,
    section: null,
    lineId: null,
    body,
  };
}

function fakeTx(email: string | null = 'adjuster@example.test') {
  const create = vi.fn().mockResolvedValue({ id: 11n });
  const createMany = vi.fn().mockResolvedValue({ count: 1 });
  const tx = {
    claimMessage: { create },
    setting: { findFirst: vi.fn().mockResolvedValue(null) },
    user: { findUnique: vi.fn().mockResolvedValue({ email }) },
    notification: { createMany },
  } as unknown as Prisma.TransactionClient;
  return { tx, create, createMany };
}

describe('createClaimMessage', () => {
  it('stores the message and queues a bell and email notification', async () => {
    const { tx, create, createMany } = fakeTx();

    await expect(createClaimMessage(tx, draft())).resolves.toBe(11n);

    expect(create).toHaveBeenCalledWith({
      data: {
        tenant_id: 1n,
        group_id: 7n,
        from_user_id: 9n,
        to_user_id: 5n,
        section: null,
        line_id: null,
        body: 'Receipt missing for file 192938.',
      },
      select: { id: true },
    });
    expect(createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ channel: 'BELL', template_code: 'CLAIM_MESSAGE', user_id: 5n }),
        expect.objectContaining({ channel: 'EMAIL', template_code: 'CLAIM_MESSAGE', user_id: 5n }),
      ],
    });
  });

  it('skips email when the recipient has none and truncates a long preview', async () => {
    const { tx, createMany } = fakeTx(null);

    await createClaimMessage(tx, draft('x'.repeat(400)));

    const rows = createMany.mock.calls[0]?.[0] as { data: Array<Record<string, unknown>> };
    expect(rows.data).toHaveLength(1);
    expect(rows.data[0]).toMatchObject({ channel: 'BELL' });
    expect(String((rows.data[0]?.['payload'] as { body: string }).body)).toHaveLength(281);
  });
});

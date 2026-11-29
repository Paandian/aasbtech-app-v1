import { describe, expect, it, vi } from 'vitest';

import { createNotificationService } from './service.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['adjuster'],
  permissions: [],
  branch_ids: [],
};

/** Only the `notification` delegate is exercised; every delete is a scoped `deleteMany`. */
function clientWith(deleteMany: ReturnType<typeof vi.fn>): PrismaClient {
  return { notification: { deleteMany } } as unknown as PrismaClient;
}

describe('notification service delete scoping', () => {
  it('deletes one BELL row for the signed-in user only', async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });

    await createNotificationService(clientWith(deleteMany)).delete(auth, 9n);

    expect(deleteMany).toHaveBeenCalledWith({
      where: { tenant_id: 1n, user_id: 5n, channel: 'BELL', id: 9n },
    });
  });

  it('refuses a missing or someone else’s notification', async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 0 });

    await expect(createNotificationService(clientWith(deleteMany)).delete(auth, 9n)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('bulk deletes the selected ids under the same scope and short-circuits an empty list', async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 2 });
    const service = createNotificationService(clientWith(deleteMany));

    await expect(service.deleteMany(auth, [])).resolves.toBe(0);
    expect(deleteMany).not.toHaveBeenCalled();

    await expect(service.deleteMany(auth, [9n, 10n])).resolves.toBe(2);
    expect(deleteMany).toHaveBeenCalledWith({
      where: { tenant_id: 1n, user_id: 5n, channel: 'BELL', id: { in: [9n, 10n] } },
    });
  });
});

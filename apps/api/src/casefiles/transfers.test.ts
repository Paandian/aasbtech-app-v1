import { describe, expect, it, vi } from 'vitest';

import { createCasefileTransferService } from './transfers.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: ['casefile.read.all', 'casefile.transfer'],
  branch_ids: [],
};

const input = { role: 'ADJUSTER' as const, assignee_user_id: 9, expected_version: 3 };

function serviceFor(casefile: { id: bigint; phase: string; branch_id: bigint | null; row_version: number }) {
  const prisma = {
    casefile: { findFirst: vi.fn(async () => casefile) },
    $transaction: vi.fn(),
  };
  return { service: createCasefileTransferService(prisma as unknown as PrismaClient), prisma };
}

describe('casefile transfer', () => {
  it.each(['CLOSED', 'CANCELLED'])('refuses a %s casefile', async (phase) => {
    const { service, prisma } = serviceFor({ id: 12345n, phase, branch_id: 6n, row_version: 3 });

    await expect(service.transfer(auth, 12345n, input, 'test')).rejects.toMatchObject({
      code: 'BUSINESS_RULE_VIOLATION',
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

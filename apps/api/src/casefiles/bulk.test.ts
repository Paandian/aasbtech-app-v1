import { describe, expect, it, vi } from 'vitest';

import { createCasefileBulkService } from './bulk.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { TransitionService } from './transitions.js';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['adjuster'],
  permissions: ['casefile.read.assigned', 'casefile.transition.investigate'],
  branch_ids: [],
};

describe('bulk acceptance', () => {
  it('resolves the action per row and reports partial failure', async () => {
    const apply = vi.fn(async (_auth, id) => ({
      data: {
        casefile: { id: Number(id), phase: 'INVESTIGATION', work_state: 'IN_PROGRESS', row_version: 2 },
        event: { id: 1, event_code: 'ADJUSTER_ACCEPTED', occurred_at: '2026-11-30T00:00:00.000Z' },
      },
    }));
    const prisma = {
      casefileAssignment: {
        findFirst: vi.fn().mockResolvedValueOnce({ role_type: 'ADJUSTER' }).mockResolvedValueOnce(null),
      },
    } as unknown as PrismaClient;
    const transitions = { apply, available: vi.fn() } as unknown as TransitionService;

    const result = await createCasefileBulkService(prisma, transitions).accept(
      auth,
      { ids: [10, 11], expected_versions: { '10': 1 } },
      'request-1',
    );

    expect(result.results).toEqual([
      { id: 10, ok: true },
      { id: 11, ok: false, error: 'This file is not assigned to you.' },
    ]);
    expect(apply).toHaveBeenCalledWith(
      auth,
      10n,
      { action: 'ACCEPT_ASSIGNMENT', expected_version: 1 },
      'bulk-request-1-10',
    );
  });
});

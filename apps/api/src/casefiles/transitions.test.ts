import { describe, expect, it, vi } from 'vitest';

import { createTransitionService } from './transitions.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['adjuster'],
  permissions: ['casefile.transition.investigate', 'claim.submit'],
  branch_ids: [],
};

const claim = {
  mileage: '120.00',
  additional: '0.00',
  sd_stamps: '15.00',
  medical_report: '0.00',
  police_doc: '0.00',
  jpj_doc: '0.00',
  misc: '0.00',
  typing: '30.00',
};

const decimal = (value: string) => ({ toFixed: () => value });

describe('transition claim capture', () => {
  it('upserts the current claim and keeps the replaced amounts in the event payload', async () => {
    const existing = {
      adjuster_id: 4n,
      mileage: decimal('10.00'),
      additional: decimal('0.00'),
      sd_stamps: decimal('0.00'),
      medical_report: decimal('0.00'),
      police_doc: decimal('0.00'),
      jpj_doc: decimal('0.00'),
      misc: decimal('0.00'),
      typing: decimal('0.00'),
    };

    const upsert = vi.fn();
    const createEvent = vi.fn().mockResolvedValue({ id: 77n });
    const stampAssignment = vi.fn();

    const tx = {
      casefile: {
        findFirst: vi.fn().mockResolvedValue({
          id: 1n,
          phase: 'INVESTIGATION',
          work_state: 'IN_PROGRESS',
          row_version: 3,
          workflow_definition_id: 1n,
          branch_id: 2n,
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      workflowTransition: {
        findFirst: vi.fn().mockResolvedValue({
          action_code: 'COMPLETE_INVESTIGATION',
          from_phase: 'INVESTIGATION',
          from_state: 'IN_PROGRESS',
          to_phase: 'EDITING',
          to_state: 'UNASSIGNED',
          required_permission: 'casefile.transition.investigate',
          requires_comment: false,
          requires_assignee_role: 'ADJUSTER',
        }),
      },
      casefileAssignment: {
        findMany: vi.fn().mockResolvedValue([{ id: 9n, role_type: 'ADJUSTER', user_id: 5n }]),
        updateMany: vi.fn(),
        create: vi.fn(),
        update: stampAssignment,
      },
      casefileClaim: {
        findUnique: vi.fn().mockResolvedValue(existing),
        upsert,
      },
      casefileEvent: { create: createEvent },
      user: { findFirst: vi.fn() },
      idempotencyKey: { create: vi.fn() },
    };

    const prisma = {
      idempotencyKey: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn() },
      $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    } as unknown as PrismaClient;

    const service = createTransitionService(prisma);
    const response = await service.apply(
      auth,
      1n,
      { action: 'COMPLETE_INVESTIGATION', claim, expected_version: 3 },
      'idem-1',
    );

    expect(upsert).toHaveBeenCalledTimes(1);
    const upsertArgs = upsert.mock.calls[0]?.[0];
    expect(upsertArgs.where).toEqual({ casefile_id: 1n });
    expect(upsertArgs.create).toMatchObject({ casefile_id: 1n, adjuster_id: 5n, ...claim, created_by: 5n });
    expect(upsertArgs.update).toMatchObject({ adjuster_id: 5n, ...claim });

    expect(stampAssignment).toHaveBeenCalledWith({
      where: { id: 9n },
      data: { completed_at: expect.any(Date) },
    });

    const payload = createEvent.mock.calls[0]?.[0].data.payload;
    expect(payload.claim).toEqual(claim);
    expect(payload.previous_claim).toEqual({
      adjuster_id: 4,
      mileage: '10.00',
      additional: '0.00',
      sd_stamps: '0.00',
      medical_report: '0.00',
      police_doc: '0.00',
      jpj_doc: '0.00',
      misc: '0.00',
      typing: '0.00',
    });

    expect(response.data.casefile).toEqual({
      id: 1,
      phase: 'EDITING',
      work_state: 'UNASSIGNED',
      row_version: 4,
    });
  });
});

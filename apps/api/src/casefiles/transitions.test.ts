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
    const createMany = vi.fn();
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
      setting: { findFirst: vi.fn().mockResolvedValue(null) },
      user: {
        findFirst: vi.fn(),
        // The actor is also the branch manager in this fixture: they must still receive the stage notice.
        findMany: vi.fn().mockResolvedValue([{ id: 5n }]),
        findUnique: vi.fn().mockResolvedValue({ email: null }),
      },
      notification: { createMany },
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

    expect(createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          channel: 'BELL',
          user_id: 5n,
          template_code: 'CASEFILE_STAGE_CHANGED',
          payload: expect.objectContaining({
            casefile_id: 1,
            action: 'COMPLETE_INVESTIGATION',
            phase: 'EDITING',
            state: 'UNASSIGNED',
          }),
        }),
      ],
    });
  });

  it('queues a bell notification for the person receiving the file', async () => {
    const createAssignment = vi.fn();
    const createMany = vi.fn();

    const tx = {
      casefile: {
        findFirst: vi.fn().mockResolvedValue({
          id: 1n,
          reference_no: 'AA/TPBI/BI/1/26/KL',
          phase: 'EDITING',
          work_state: 'UNASSIGNED',
          row_version: 3,
          workflow_definition_id: 1n,
          branch_id: 2n,
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      workflowTransition: {
        findFirst: vi.fn().mockResolvedValue({
          action_code: 'ASSIGN_EDITOR',
          from_phase: 'EDITING',
          from_state: 'UNASSIGNED',
          to_phase: 'EDITING',
          to_state: 'ASSIGNED',
          required_permission: 'casefile.assign.editor',
          requires_comment: false,
          requires_assignee_role: null,
        }),
      },
      casefileAssignment: {
        findMany: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn(),
        create: createAssignment,
        update: vi.fn(),
      },
      casefileEvent: { create: vi.fn().mockResolvedValue({ id: 78n }) },
      casefileClaim: { findUnique: vi.fn(), upsert: vi.fn() },
      setting: { findFirst: vi.fn().mockResolvedValue(null) },
      user: {
        findFirst: vi.fn().mockResolvedValue({
          id: 88n,
          user_roles: [{ role: { code: 'editor' } }],
          user_branches: [{ branch_id: 2n }],
        }),
        findUnique: vi.fn().mockResolvedValue({ email: 'editor@example.test' }),
      },
      notification: { createMany },
      idempotencyKey: { create: vi.fn() },
    };

    const prisma = {
      idempotencyKey: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn() },
      $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    } as unknown as PrismaClient;

    const service = createTransitionService(prisma);
    await service.apply(
      {
        ...auth,
        permissions: ['casefile.assign.editor'],
      },
      1n,
      { action: 'ASSIGN_EDITOR', assignee_user_id: 88, expected_version: 3 },
      'idem-2',
    );

    expect(createAssignment).toHaveBeenCalledTimes(1);
    expect(createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          channel: 'BELL',
          user_id: 88n,
          template_code: 'CASEFILE_ASSIGNED',
          payload: expect.objectContaining({
            casefile_id: 1,
            reference_no: 'AA/TPBI/BI/1/26/KL',
            action: 'ASSIGN_EDITOR',
          }),
        }),
        expect.objectContaining({ channel: 'EMAIL', user_id: 88n, template_code: 'CASEFILE_ASSIGNED' }),
      ],
    });
  });

  it('notifies the actor when they assign the file to themselves', async () => {
    const createMany = vi.fn();
    const tx = {
      casefile: {
        findFirst: vi.fn().mockResolvedValue({
          id: 1n,
          reference_no: 'AA/TPBI/BI/1/26/KL',
          phase: 'EDITING',
          work_state: 'UNASSIGNED',
          row_version: 3,
          workflow_definition_id: 1n,
          branch_id: 2n,
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      workflowTransition: {
        findFirst: vi.fn().mockResolvedValue({
          action_code: 'ASSIGN_EDITOR',
          from_phase: 'EDITING',
          from_state: 'UNASSIGNED',
          to_phase: 'EDITING',
          to_state: 'ASSIGNED',
          required_permission: 'casefile.assign.editor',
          requires_comment: false,
          requires_assignee_role: null,
        }),
      },
      casefileAssignment: {
        findMany: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      casefileEvent: { create: vi.fn().mockResolvedValue({ id: 79n }) },
      casefileClaim: { findUnique: vi.fn(), upsert: vi.fn() },
      setting: { findFirst: vi.fn().mockResolvedValue(null) },
      user: {
        findFirst: vi.fn().mockResolvedValue({
          id: 5n,
          user_roles: [{ role: { code: 'editor' } }],
          user_branches: [{ branch_id: 2n }],
        }),
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn().mockResolvedValue({ email: null }),
      },
      notification: { createMany },
      idempotencyKey: { create: vi.fn() },
    };

    const prisma = {
      idempotencyKey: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn() },
      $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    } as unknown as PrismaClient;

    await createTransitionService(prisma).apply(
      { ...auth, permissions: ['casefile.assign.editor'] },
      1n,
      { action: 'ASSIGN_EDITOR', assignee_user_id: 5, expected_version: 3 },
      'idem-self',
    );

    expect(createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ channel: 'BELL', user_id: 5n, template_code: 'CASEFILE_ASSIGNED' })],
    });
  });

  it('notifies the receiving branch managers and clerks on a branch handoff', async () => {
    const createMany = vi.fn();
    const findRecipients = vi.fn().mockResolvedValue([{ id: 88n }, { id: 89n }]);

    const tx = {
      casefile: {
        findFirst: vi.fn().mockResolvedValue({
          id: 1n,
          reference_no: 'AA/TPBI/BI/1/26/JB',
          phase: 'INTAKE',
          work_state: 'UNASSIGNED',
          row_version: 3,
          workflow_definition_id: 1n,
          branch_id: null,
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      workflowTransition: {
        findFirst: vi.fn().mockResolvedValue({
          action_code: 'ASSIGN_BRANCH',
          from_phase: 'INTAKE',
          from_state: 'UNASSIGNED',
          to_phase: 'INTAKE',
          to_state: 'ASSIGNED',
          required_permission: 'casefile.assign.branch',
          requires_comment: false,
          requires_assignee_role: null,
        }),
      },
      casefileAssignment: {
        findMany: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      casefileEvent: { create: vi.fn().mockResolvedValue({ id: 79n }) },
      casefileClaim: { findUnique: vi.fn(), upsert: vi.fn() },
      setting: { findFirst: vi.fn().mockResolvedValue(null) },
      user: {
        findFirst: vi.fn(),
        findMany: findRecipients,
        findUnique: vi.fn().mockResolvedValue({ email: 'branch@example.test' }),
      },
      notification: { createMany },
      idempotencyKey: { create: vi.fn() },
    };

    const prisma = {
      idempotencyKey: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn() },
      $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    } as unknown as PrismaClient;

    const service = createTransitionService(prisma);
    await service.apply(
      {
        ...auth,
        roles: ['admin'],
        permissions: ['casefile.assign.branch'],
      },
      1n,
      { action: 'ASSIGN_BRANCH', branch_id: 2, expected_version: 3 },
      'idem-3',
    );

    expect(findRecipients).toHaveBeenCalledWith({
      where: expect.objectContaining({
        tenant_id: 1n,
        user_branches: { some: { branch_id: 2n } },
        user_roles: { some: { role: { code: { in: ['branchmanager', 'branchclerk'] } } } },
      }),
      select: { id: true },
    });
    expect(createMany).toHaveBeenCalledTimes(2);
    expect(createMany).toHaveBeenNthCalledWith(1, {
      data: [
        expect.objectContaining({
          channel: 'BELL',
          user_id: 88n,
          template_code: 'CASEFILE_BRANCH_ASSIGNED',
          payload: expect.objectContaining({
            casefile_id: 1,
            reference_no: 'AA/TPBI/BI/1/26/JB',
            branch_id: 2,
          }),
        }),
        expect.objectContaining({ channel: 'EMAIL', user_id: 88n, template_code: 'CASEFILE_BRANCH_ASSIGNED' }),
      ],
    });
    expect(createMany).toHaveBeenNthCalledWith(2, {
      data: [
        expect.objectContaining({ channel: 'BELL', user_id: 89n, template_code: 'CASEFILE_BRANCH_ASSIGNED' }),
        expect.objectContaining({ channel: 'EMAIL', user_id: 89n, template_code: 'CASEFILE_BRANCH_ASSIGNED' }),
      ],
    });
  });

  it('refuses to complete editing when no edited report was uploaded', async () => {
    const createEvent = vi.fn();
    const tx = {
      casefile: {
        findFirst: vi.fn().mockResolvedValue({
          id: 1n,
          reference_no: 'AA/TPBI/BI/1/26/KL',
          claim_no: null,
          phase: 'EDITING',
          work_state: 'IN_PROGRESS',
          row_version: 3,
          workflow_definition_id: 1n,
          branch_id: 2n,
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      workflowTransition: {
        findFirst: vi.fn().mockResolvedValue({
          action_code: 'COMPLETE_EDITING',
          from_phase: 'EDITING',
          from_state: 'IN_PROGRESS',
          to_phase: 'APPROVAL',
          to_state: 'IN_PROGRESS',
          required_permission: 'casefile.transition.edit',
          requires_comment: false,
          requires_assignee_role: 'EDITOR',
        }),
      },
      casefileAssignment: {
        findMany: vi.fn().mockResolvedValue([{ id: 9n, role_type: 'EDITOR', user_id: 5n }]),
        updateMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      document: { count: vi.fn().mockResolvedValue(0) },
      casefileEvent: { create: createEvent },
      casefileClaim: { findUnique: vi.fn(), upsert: vi.fn() },
      user: { findFirst: vi.fn(), findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn() },
      setting: { findFirst: vi.fn() },
      notification: { createMany: vi.fn() },
      idempotencyKey: { create: vi.fn() },
    };

    const prisma = {
      idempotencyKey: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn() },
      $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    } as unknown as PrismaClient;

    const service = createTransitionService(prisma);
    await expect(
      service.apply(
        {
          ...auth,
          roles: ['editor'],
          permissions: ['casefile.read.assigned', 'casefile.transition.edit'],
        },
        1n,
        { action: 'COMPLETE_EDITING', expected_version: 3 },
        'idem-4',
      ),
    ).rejects.toThrow(/Upload the edited case report/);
    expect(createEvent).not.toHaveBeenCalled();
  });

  it('records the upload confirmation when the edited report exists', async () => {
    const createEvent = vi.fn().mockResolvedValue({ id: 80n });
    const stampAssignment = vi.fn();
    const tx = {
      casefile: {
        findFirst: vi.fn().mockResolvedValue({
          id: 1n,
          reference_no: 'AA/TPBI/BI/1/26/KL',
          claim_no: null,
          phase: 'EDITING',
          work_state: 'IN_PROGRESS',
          row_version: 3,
          workflow_definition_id: 1n,
          branch_id: 2n,
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      workflowTransition: {
        findFirst: vi.fn().mockResolvedValue({
          action_code: 'COMPLETE_EDITING',
          from_phase: 'EDITING',
          from_state: 'IN_PROGRESS',
          to_phase: 'APPROVAL',
          to_state: 'IN_PROGRESS',
          required_permission: 'casefile.transition.edit',
          requires_comment: false,
          requires_assignee_role: 'EDITOR',
        }),
      },
      casefileAssignment: {
        findMany: vi.fn().mockResolvedValue([{ id: 9n, role_type: 'EDITOR', user_id: 5n }]),
        updateMany: vi.fn(),
        create: vi.fn(),
        update: stampAssignment,
      },
      document: { count: vi.fn().mockResolvedValue(1) },
      casefileEvent: { create: createEvent },
      casefileClaim: { findUnique: vi.fn(), upsert: vi.fn() },
      user: { findFirst: vi.fn(), findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn() },
      setting: { findFirst: vi.fn() },
      notification: { createMany: vi.fn() },
      idempotencyKey: { create: vi.fn() },
    };

    const prisma = {
      idempotencyKey: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn() },
      $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    } as unknown as PrismaClient;

    const service = createTransitionService(prisma);
    const response = await service.apply(
      {
        ...auth,
        roles: ['editor'],
        permissions: ['casefile.read.assigned', 'casefile.transition.edit'],
      },
      1n,
      { action: 'COMPLETE_EDITING', expected_version: 3 },
      'idem-5',
    );

    expect(response.data.casefile).toMatchObject({ phase: 'APPROVAL', work_state: 'IN_PROGRESS' });
    expect(stampAssignment).toHaveBeenCalledWith({
      where: { id: 9n },
      data: { completed_at: expect.any(Date) },
    });
    expect(createEvent.mock.calls[0]?.[0].data.payload).toMatchObject({ upload_confirmed: true });
  });
});

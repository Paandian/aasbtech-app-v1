import { describe, expect, it, vi } from 'vitest';

import { createAdminMasterService } from './master.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { Logger } from 'pino';

const auth: AuthContext = {
  user_id: 1n,
  tenant_id: 1n,
  roles: ['super_admin'],
  permissions: ['admin.masterdata'],
  branch_ids: [],
};

const context = { ip: '127.0.0.1', user_agent: 'vitest' };
const logger = { error: vi.fn() } as unknown as Logger;

function branchRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 10n,
    code: 'TEST-HQ',
    name: 'Test HQ',
    is_active: true,
    created_at: new Date('2026-01-01T00:00:00.000Z'),
    updated_at: new Date('2026-01-01T00:00:00.000Z'),
    _count: { user_branches: 0, casefiles: 0, assignments: 0 },
    ...overrides,
  };
}

function fakePrisma() {
  const prisma = {
    branch: {
      findFirst: vi.fn(async () => null as unknown),
      create: vi.fn(async (args: { data: { code: string; name: string } }) =>
        branchRecord({ code: args.data.code, name: args.data.name }),
      ),
      update: vi.fn(async () => branchRecord({ is_active: false })),
    },
    insurer: { findFirst: vi.fn(async () => ({ id: 1n }) as unknown) },
    fileClassification: { findFirst: vi.fn(async () => ({ id: 2n }) as unknown) },
    tatThreshold: {
      findFirst: vi.fn(async () => null as unknown),
      create: vi.fn(async () => ({}) as unknown),
    },
    auditEvent: { create: vi.fn(async () => ({})) },
  };

  return { prisma: prisma as unknown as PrismaClient, calls: prisma };
}

describe('admin master service', () => {
  it('normalises a code, creates the row and writes the audit event', async () => {
    const { prisma, calls } = fakePrisma();
    const service = createAdminMasterService(prisma, logger);

    const created = await service.create(auth, 'branch', { code: 'test-hq', name: 'Test HQ' }, context);

    expect(created.code).toBe('TEST-HQ');
    expect(calls.branch.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ code: 'TEST-HQ', tenant_id: 1n }) }),
    );
    expect(calls.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'ADMIN_MASTER_CREATED', entity_type: 'branch', entity_id: 10n }),
      }),
    );
  });

  it('refuses a duplicate code before creating a row', async () => {
    const { prisma, calls } = fakePrisma();
    calls.branch.findFirst.mockResolvedValueOnce({ id: 99n } as never);
    const service = createAdminMasterService(prisma, logger);

    await expect(service.create(auth, 'branch', { code: 'TEST-HQ', name: 'Duplicate' }, context)).rejects.toMatchObject(
      { code: 'DUPLICATE' },
    );
    expect(calls.branch.create).not.toHaveBeenCalled();
  });

  it('records deactivation as its own audit action', async () => {
    const { prisma, calls } = fakePrisma();
    calls.branch.findFirst.mockResolvedValueOnce(branchRecord() as never);
    const service = createAdminMasterService(prisma, logger);

    const updated = await service.update(auth, 'branch', 10n, { is_active: false }, context);

    expect(updated.is_active).toBe(false);
    expect(calls.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'ADMIN_MASTER_DEACTIVATED' }) }),
    );
  });

  it('rejects an overlapping TAT window for the same insurer and classification', async () => {
    const { prisma, calls } = fakePrisma();
    calls.tatThreshold.findFirst.mockResolvedValueOnce({ id: 55n } as never);
    const service = createAdminMasterService(prisma, logger);

    await expect(
      service.create(
        auth,
        'tat-threshold',
        {
          insurer_id: 1,
          file_classification_id: 2,
          alert_days: 10,
          max_days: 20,
          effective_from: '2026-01-01',
        },
        context,
      ),
    ).rejects.toMatchObject({ code: 'BUSINESS_RULE_VIOLATION', message: expect.stringMatching(/overlap/) });
    expect(calls.tatThreshold.create).not.toHaveBeenCalled();
  });

  it('rejects alert days above the maximum before touching the database', async () => {
    const { prisma, calls } = fakePrisma();
    const service = createAdminMasterService(prisma, logger);

    await expect(
      service.create(
        auth,
        'tat-threshold',
        {
          insurer_id: 1,
          file_classification_id: 2,
          alert_days: 30,
          max_days: 20,
          effective_from: '2026-01-01',
        },
        context,
      ),
    ).rejects.toThrow(/Alert days cannot exceed maximum days/);
    expect(calls.tatThreshold.findFirst).not.toHaveBeenCalled();
  });
});

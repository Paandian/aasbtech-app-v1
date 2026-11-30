import { describe, expect, it, vi } from 'vitest';

import { createAdminIntegrationsService } from './integrations.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { Logger } from 'pino';

const auth: AuthContext = {
  user_id: 1n,
  tenant_id: 1n,
  roles: ['admin'],
  permissions: ['integration.view', 'integration.approve'],
  branch_ids: [],
};
const context = { ip: '127.0.0.1', user_agent: 'vitest' };
const logger = { error: vi.fn() } as unknown as Logger;

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 1n,
    batch_id: 2n,
    external_case_id: 'MER-1',
    claim_no: 'CLM-1',
    claim_action: 'Edited',
    status: 'PENDING',
    error: null,
    review_comment: null,
    reviewed_by: null,
    processed_at: null,
    casefile_id: null,
    matched_casefile_id: null,
    batch: {
      file_name: 'merimen-backlog',
      source: 'MERIMEN',
      received_at: new Date('2026-11-24T10:00:00.000Z'),
    },
    casefile: null,
    payload: {
      insured_id_no: '900101-14-5555',
      insured_name: 'Test Insured',
      date_of_loss: '2026-03-29',
      handling_insurer: 'MSIG INSURANCE (MALAYSIA) BHD',
      place_of_loss: '50000 JALAN KUCHING',
    },
    ...overrides,
  };
}

const casefile = {
  id: 10n,
  created_at: new Date('2026-01-01T00:00:00.000Z'),
  department: { name: 'TPBI' },
  file_classification: { code: 'BI' },
  branch: { code: 'KL' },
};

function fakePrisma() {
  const prisma = {
    integrationRow: {
      findFirst: vi.fn(),
      findMany: vi.fn(async () => []),
      update: vi.fn(async () => ({})),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    integrationBatch: { count: vi.fn(async () => 0) },
    insurer: { findMany: vi.fn(async () => [{ id: 7n, name: 'MSIG INSURANCE (MALAYSIA) BHD' }]) },
    $queryRaw: vi.fn(async () => [{ id: 10n }]),
    $transaction: vi.fn(async (work: unknown) =>
      Array.isArray(work) ? Promise.all(work) : (work as () => Promise<unknown>)(),
    ),
    user: {
      findMany: vi.fn(async () => [{ id: 1n, username: 'super', full_name: 'Super Admin' }]),
    },
    auditEvent: { create: vi.fn(async () => ({})) },
    jobRun: { create: vi.fn(async () => ({ id: 3n })), update: vi.fn(async () => ({})) },
  };
  return { prisma: prisma as unknown as PrismaClient, calls: prisma };
}

function casefileCreate(resultId = 11n) {
  return {
    create: vi.fn(async () => ({ id: Number(resultId), reference: 'AA/TPBI/BI/11/26' })),
  };
}

function deps() {
  return {
    storage: {
      read: vi.fn(async () => null),
      write: vi.fn(async () => undefined),
      delete: vi.fn(async () => undefined),
      list: vi.fn(async () => []),
      describe: () => 'test',
    },
    openSource: () => ({
      list: vi.fn(async () => []),
      read: vi.fn(async () => Buffer.from('')),
      move: vi.fn(async () => 'moved.csv'),
      remove: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
    }),
  };
}

describe('admin integrations service', () => {
  it('approves a pending row, links one matching casefile and audits the decision', async () => {
    const { prisma, calls } = fakePrisma();
    calls.integrationRow.findFirst.mockResolvedValueOnce(row() as never).mockResolvedValueOnce(
      row({
        status: 'APPROVED',
        reviewed_by: 1n,
        review_comment: 'Claim matches',
        processed_at: new Date('2026-11-27T01:00:00.000Z'),
        casefile_id: 10n,
        casefile,
      }) as never,
    );

    const service = createAdminIntegrationsService(prisma, logger, casefileCreate(), deps());
    const result = await service.approve(auth, 1n, { comment: 'Claim matches' }, context);

    expect(result).toMatchObject({
      status: 'APPROVED',
      casefile_id: 10,
      casefile_reference: 'AA/TPBI/BI/10/26/KL',
      reviewer_name: 'super',
      review_comment: 'Claim matches',
    });
    expect(calls.integrationRow.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'APPROVED', casefile_id: 10n, reviewed_by: 1n }),
      }),
    );
    expect(calls.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'INTEGRATION_ROW_APPROVED', entity_type: 'integration-row' }),
      }),
    );
  });

  it('rejects with the reason, clears any casefile link and audits', async () => {
    const { prisma, calls } = fakePrisma();
    calls.integrationRow.findFirst
      .mockResolvedValueOnce(row({ casefile_id: 10n, casefile }) as never)
      .mockResolvedValueOnce(
        row({
          status: 'REJECTED',
          reviewed_by: 1n,
          review_comment: 'Duplicate claim',
          processed_at: new Date('2026-11-27T01:00:00.000Z'),
        }) as never,
      );

    const service = createAdminIntegrationsService(prisma, logger, casefileCreate(), deps());
    const result = await service.reject(auth, 1n, { comment: 'Duplicate claim' }, context);

    expect(result.status).toBe('REJECTED');
    expect(result.casefile_id).toBeNull();
    expect(calls.integrationRow.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'REJECTED', casefile_id: null, review_comment: 'Duplicate claim' }),
      }),
    );
    expect(calls.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'INTEGRATION_ROW_REJECTED' }),
      }),
    );
  });

  it('refuses to decide a row that is no longer pending', async () => {
    const { prisma, calls } = fakePrisma();
    calls.integrationRow.findFirst.mockResolvedValueOnce(row({ status: 'APPROVED' }) as never);
    const service = createAdminIntegrationsService(prisma, logger, casefileCreate(), deps());

    await expect(service.approve(auth, 1n, {}, context)).rejects.toMatchObject({
      code: 'BUSINESS_RULE_VIOLATION',
    });
    expect(calls.integrationRow.update).not.toHaveBeenCalled();
  });

  it('redacts the insured ID number in the detail payload', async () => {
    const { prisma, calls } = fakePrisma();
    calls.integrationRow.findFirst.mockResolvedValueOnce(row() as never);
    const service = createAdminIntegrationsService(prisma, logger, casefileCreate(), deps());

    const detail = await service.detail(auth, 1n);

    expect(detail.payload).toMatchObject({ insured_id_no: '[redacted]', insured_name: 'Test Insured' });
  });

  it('creates a casefile through the Add Case service when no claim number matches', async () => {
    const { prisma, calls } = fakePrisma();
    calls.$queryRaw.mockResolvedValueOnce([] as never);
    calls.integrationRow.findFirst.mockResolvedValueOnce(row() as never).mockResolvedValueOnce(
      row({
        status: 'APPROVED',
        reviewed_by: 1n,
        processed_at: new Date('2026-11-27T01:00:00.000Z'),
        casefile_id: 10n,
        casefile,
      }) as never,
    );
    const create = casefileCreate(10n);

    const service = createAdminIntegrationsService(prisma, logger, create, deps());
    await service.approve(auth, 1n, { department_id: 4, comment: 'New file' }, context);

    expect(create.create).toHaveBeenCalledWith(
      expect.objectContaining({ permissions: auth.permissions }),
      expect.objectContaining({
        department_id: 4,
        insurer_id: 7,
        claim_no: 'CLM-1',
        date_of_loss: '2026-03-29',
        insured_name: 'Test Insured',
        place_of_loss: '50000 JALAN KUCHING',
      }),
      expect.any(String),
    );
    expect(calls.integrationRow.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ casefile_id: 10n }) }),
    );
  });

  it('rejects in bulk only pending rows and reports the skips', async () => {
    const { prisma, calls } = fakePrisma();
    calls.integrationRow.findMany.mockResolvedValueOnce([{ id: 1n, batch_id: 2n }] as never);
    const service = createAdminIntegrationsService(prisma, logger, casefileCreate(), deps());

    const result = await service.bulkReject(auth, { ids: [1, 2], comment: 'Duplicate re-send' }, context);

    expect(result).toEqual({ updated: 1, skipped: 1 });
    expect(calls.integrationRow.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'REJECTED', review_comment: 'Duplicate re-send' }),
      }),
    );
  });

  it('deletes only pending duplicates in a bulk delete', async () => {
    const { prisma, calls } = fakePrisma();
    calls.integrationRow.findMany.mockResolvedValueOnce([
      { id: 1n, external_case_id: 'MER-1', claim_no: 'CLM-1', batch_id: 2n },
    ] as never);
    const service = createAdminIntegrationsService(prisma, logger, casefileCreate(), deps());

    const result = await service.bulkDelete(auth, { ids: [1, 2] }, context);

    expect(result).toEqual({ updated: 1, skipped: 1 });
    expect(calls.integrationRow.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [1n] } } });
  });
});

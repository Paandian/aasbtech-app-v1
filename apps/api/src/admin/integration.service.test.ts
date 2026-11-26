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
    status: 'PENDING',
    error: null,
    review_comment: null,
    reviewed_by: null,
    processed_at: null,
    casefile_id: null,
    batch: {
      file_name: 'merimen-backlog',
      source: 'MERIMEN',
      received_at: new Date('2026-11-24T10:00:00.000Z'),
    },
    casefile: null,
    payload: { insured_id_no: '900101-14-5555', insured_name: 'Test Insured' },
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
      update: vi.fn(async () => ({})),
    },
    $queryRaw: vi.fn(async () => [{ id: 10n }]),
    user: {
      findMany: vi.fn(async () => [{ id: 1n, username: 'super', full_name: 'Super Admin' }]),
    },
    auditEvent: { create: vi.fn(async () => ({})) },
  };
  return { prisma: prisma as unknown as PrismaClient, calls: prisma };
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

    const service = createAdminIntegrationsService(prisma, logger);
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

    const service = createAdminIntegrationsService(prisma, logger);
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
    const service = createAdminIntegrationsService(prisma, logger);

    await expect(service.approve(auth, 1n, {}, context)).rejects.toMatchObject({
      code: 'BUSINESS_RULE_VIOLATION',
    });
    expect(calls.integrationRow.update).not.toHaveBeenCalled();
  });

  it('redacts the insured ID number in the detail payload', async () => {
    const { prisma, calls } = fakePrisma();
    calls.integrationRow.findFirst.mockResolvedValueOnce(row() as never);
    const service = createAdminIntegrationsService(prisma, logger);

    const detail = await service.detail(auth, 1n);

    expect(detail.payload).toMatchObject({ insured_id_no: '[redacted]', insured_name: 'Test Insured' });
  });
});

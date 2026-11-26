import { AdminAuditListQuerySchema } from '@aasb/contracts';
import { describe, expect, it, vi } from 'vitest';

import { createAdminAuditService, parseCasefileId } from './audit-log.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';

const superAdmin: AuthContext = {
  user_id: 1n,
  tenant_id: 1n,
  roles: ['super_admin'],
  permissions: ['admin.audit'],
  branch_ids: [],
};

const admin: AuthContext = {
  ...superAdmin,
  roles: ['admin'],
};

const securityQuery = AdminAuditListQuerySchema.parse({ tab: 'security' });
const casefileQuery = AdminAuditListQuerySchema.parse({ tab: 'casefile' });

function fakePrisma() {
  const prisma = {
    user: {
      findMany: vi.fn(async () => [{ id: 7n, username: 'auditor', full_name: 'Audit User' }]),
    },
    auditEvent: {
      count: vi.fn(async () => 0),
      findMany: vi.fn(async () => []),
    },
    casefileEvent: {
      count: vi.fn(async () => 0),
      findMany: vi.fn(async () => []),
    },
    casefile: { findMany: vi.fn(async () => []) },
  };

  return { prisma: prisma as unknown as PrismaClient, calls: prisma };
}

describe('global audit service', () => {
  it('parses a casefile reference and a bare id', () => {
    expect(parseCasefileId('236982')).toBe(236982n);
    expect(parseCasefileId('AA/TPBI/BI/236982/26/KL')).toBe(236982n);
    expect(parseCasefileId('AA/TPBI/BI/not-an-id/26/KL')).toBeNull();
  });

  it('refuses CSV export to an ordinary administrator', async () => {
    const { prisma, calls } = fakePrisma();
    const service = createAdminAuditService(prisma);

    await expect(service.exportCsv(admin, securityQuery)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(calls.auditEvent.findMany).not.toHaveBeenCalled();
  });

  it('returns an honest empty set when security rows are asked for a migration source', async () => {
    const { prisma, calls } = fakePrisma();
    const service = createAdminAuditService(prisma);

    const result = await service.list(superAdmin, { ...securityQuery, source: 'MIGRATION' });

    expect(result.meta.total).toBe(0);
    expect(result.data).toEqual([]);
    expect(calls.auditEvent.count).not.toHaveBeenCalled();
  });

  it('redacts sensitive keys and builds a display summary for a security row', async () => {
    const { prisma, calls } = fakePrisma();
    calls.auditEvent.count.mockResolvedValueOnce(1);
    calls.auditEvent.findMany.mockResolvedValueOnce([
      {
        id: 11n,
        action: 'ADMIN_USER_UPDATED',
        entity_type: 'user',
        entity_id: 7n,
        actor_user_id: 7n,
        before: { username: 'auditor', password: 'never-render' },
        after: { username: 'auditor', full_name: 'Audit User', nric_enc: 'sealed' },
        ip: '127.0.0.1',
        user_agent: 'vitest',
        occurred_at: new Date('2026-11-26T10:00:00.000Z'),
      },
    ] as never);

    const service = createAdminAuditService(prisma);
    const result = await service.list(superAdmin, securityQuery);

    expect(result.meta.total).toBe(1);
    expect(result.data[0]).toMatchObject({
      kind: 'security',
      actor_name: 'auditor',
      summary: 'auditor · Audit User',
      source: 'API',
    });
    const row = result.data[0];
    if (row?.kind !== 'security') throw new Error('expected a security row');
    expect(row.after).toEqual({ username: 'auditor', full_name: 'Audit User', nric_enc: '[redacted]' });
    expect(row.before).toEqual({ username: 'auditor', password: '[redacted]' });
  });

  it('resolves a casefile reference and redacts the payload', async () => {
    const { prisma, calls } = fakePrisma();
    calls.casefileEvent.count.mockResolvedValueOnce(1);
    calls.casefileEvent.findMany.mockResolvedValueOnce([
      {
        id: 12n,
        event_code: 'CASE_EDITED',
        phase_from: 'INVESTIGATION',
        phase_to: 'INVESTIGATION',
        state_from: 'IN_PROGRESS',
        state_to: 'IN_PROGRESS',
        actor_user_id: 7n,
        casefile_id: 10n,
        source: 'MIGRATION',
        payload: { fields: ['insured_name'], token: 'never-render' },
        occurred_at: new Date('2026-11-26T10:00:00.000Z'),
      },
    ] as never);
    calls.casefile.findMany.mockResolvedValueOnce([
      {
        id: 10n,
        created_at: new Date('2026-01-01T00:00:00.000Z'),
        department: { name: 'TPBI' },
        file_classification: { code: 'BI' },
        branch: { code: 'KL' },
      },
    ] as never);

    const service = createAdminAuditService(prisma);
    const result = await service.list(superAdmin, casefileQuery);

    expect(result.data[0]).toMatchObject({
      kind: 'casefile',
      casefile_id: 10,
      casefile_reference: 'AA/TPBI/BI/10/26/KL',
      source: 'MIGRATION',
      summary: 'Changed: insured_name',
    });
    const row = result.data[0];
    if (row?.kind !== 'casefile') throw new Error('expected a casefile row');
    expect(row.payload).toEqual({ fields: ['insured_name'], token: '[redacted]' });
  });

  it('writes a CSV with a BOM, header and filter-independent row values', async () => {
    const { prisma, calls } = fakePrisma();
    calls.auditEvent.findMany.mockResolvedValueOnce([
      {
        id: 11n,
        action: 'AUTH_SIGNIN',
        entity_type: 'user',
        entity_id: 7n,
        actor_user_id: 7n,
        before: null,
        after: null,
        ip: '127.0.0.1',
        user_agent: 'vitest',
        occurred_at: new Date('2026-11-26T10:00:00.000Z'),
      },
    ] as never);

    const service = createAdminAuditService(prisma);
    const csv = await service.exportCsv(superAdmin, securityQuery);

    expect(csv.startsWith('\uFEFFOccurred at,Actor,Action,Entity,Summary,Source')).toBe(true);
    expect(csv).toContain('AUTH_SIGNIN');
    expect(csv).toContain('user #7');
  });

  it('neutralises a spreadsheet formula in an exported cell', async () => {
    const { prisma, calls } = fakePrisma();
    calls.user.findMany.mockResolvedValueOnce([{ id: 7n, username: '=cmd', full_name: 'Audit User' }] as never);
    calls.auditEvent.findMany.mockResolvedValueOnce([
      {
        id: 11n,
        action: 'AUTH_SIGNIN',
        entity_type: 'user',
        entity_id: 7n,
        actor_user_id: 7n,
        before: null,
        after: null,
        ip: '127.0.0.1',
        user_agent: 'vitest',
        occurred_at: new Date('2026-11-26T10:00:00.000Z'),
      },
    ] as never);

    const service = createAdminAuditService(prisma);
    const csv = await service.exportCsv(superAdmin, securityQuery);

    expect(csv).toContain("'=cmd");
  });
});

import { describe, expect, it, vi } from 'vitest';

import { createAdminTenantService } from './tenant.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { Logger } from 'pino';

const auth: AuthContext = {
  user_id: 1n,
  tenant_id: 1n,
  roles: ['super_admin'],
  permissions: ['admin.settings'],
  branch_ids: [],
};

const context = { ip: '127.0.0.1', user_agent: 'vitest' };
const logger = { error: vi.fn() } as unknown as Logger;

function tenantRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 1n,
    code: 'AASB',
    name: 'Associated Adjusters Sdn Bhd',
    slug: 'aasb',
    short_name: 'AASB',
    footer_note: 'Licensed Loss Adjusters & Investigators',
    logo_url: null,
    ...overrides,
  };
}

function fakePrisma(options: { current?: Record<string, unknown> | null; clash?: boolean } = {}) {
  let current = options.current === undefined ? tenantRecord() : options.current;
  const prisma = {
    tenant: {
      findUnique: vi.fn(async () => current),
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        if ('slug' in where && 'id' in where) return options.clash ? { id: 2n } : null;
        return current;
      }),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        current = { ...(current ?? tenantRecord()), ...data };
        return current;
      }),
    },
    auditEvent: { create: vi.fn(async () => ({})) },
  };

  return { prisma: prisma as unknown as PrismaClient, calls: prisma };
}

describe('admin tenant service', () => {
  it('returns the profile for the signed-in tenant', async () => {
    const { prisma } = fakePrisma();
    const service = createAdminTenantService(prisma, logger);

    await expect(service.get(auth)).resolves.toEqual({
      id: 1,
      code: 'AASB',
      name: 'Associated Adjusters Sdn Bhd',
      slug: 'aasb',
      short_name: 'AASB',
      footer_note: 'Licensed Loss Adjusters & Investigators',
      logo_url: null,
    });
  });

  it('updates branding and records before and after', async () => {
    const { prisma, calls } = fakePrisma();
    const service = createAdminTenantService(prisma, logger);

    const updated = await service.update(
      auth,
      {
        name: 'Associated Adjusters Malaysia',
        slug: 'aasb-my',
        footer_note: null,
        logo_url: 'https://cdn.example.com/logo.svg',
      },
      context,
    );

    expect(updated).toMatchObject({
      name: 'Associated Adjusters Malaysia',
      slug: 'aasb-my',
      footer_note: null,
      logo_url: 'https://cdn.example.com/logo.svg',
    });
    expect(calls.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'ADMIN_TENANT_UPDATED',
          entity_type: 'tenant',
          entity_id: 1n,
          before: expect.objectContaining({ slug: 'aasb' }),
          after: expect.objectContaining({ slug: 'aasb-my' }),
        }),
      }),
    );
  });

  it('refuses a slug another tenant already uses', async () => {
    const { prisma, calls } = fakePrisma({ clash: true });
    const service = createAdminTenantService(prisma, logger);

    await expect(service.update(auth, { slug: 'taken' }, context)).rejects.toMatchObject({ code: 'DUPLICATE' });
    expect(calls.tenant.update).not.toHaveBeenCalled();
  });

  it('looks up an active workspace by slug for the sign-in page', async () => {
    const { prisma, calls } = fakePrisma();
    const service = createAdminTenantService(prisma, logger);

    await expect(service.publicProfile('aasb')).resolves.toMatchObject({ slug: 'aasb', name: expect.any(String) });
    expect(calls.tenant.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: 'ACTIVE', slug: 'aasb' }) }),
    );
  });

  it('returns the default active workspace when no slug is given', async () => {
    const { prisma, calls } = fakePrisma();
    const service = createAdminTenantService(prisma, logger);

    await service.publicProfile();

    expect(calls.tenant.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'ACTIVE' }, orderBy: { id: 'asc' } }),
    );
  });

  it('reports a missing workspace', async () => {
    const { prisma } = fakePrisma({ current: null });
    const service = createAdminTenantService(prisma, logger);

    await expect(service.publicProfile('ghost')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.get(auth)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

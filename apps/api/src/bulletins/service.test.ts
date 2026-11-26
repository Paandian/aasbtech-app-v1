import { AdminBulletinCreateSchema } from '@aasb/contracts';
import { describe, expect, it, vi } from 'vitest';

import { createBulletinService } from './service.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { Logger } from 'pino';

const NOW = new Date('2026-11-27T09:00:00.000Z');
const context = { ip: '127.0.0.1', user_agent: 'vitest' };
const logger = { error: vi.fn() } as unknown as Logger;

const auth: AuthContext = {
  user_id: 2n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: ['admin.masterdata'],
  branch_ids: [10n],
};

function bulletin(overrides: Record<string, unknown> = {}) {
  return {
    id: 1n,
    tenant_id: 1n,
    title: 'Notice',
    body: 'Body',
    severity: 'info',
    audience_roles: [],
    audience_branch_ids: [],
    starts_at: null,
    expires_at: null,
    is_active: true,
    created_by: 2n,
    created_at: new Date('2026-11-01T00:00:00.000Z'),
    updated_at: new Date('2026-11-01T00:00:00.000Z'),
    ...overrides,
  };
}

function fakePrisma(initial: ReturnType<typeof bulletin>[]) {
  const rows = [...initial];
  let nextId = 100n;
  const audits: Array<Record<string, unknown>> = [];

  const prisma = {
    tenant: {
      findFirst: vi.fn(async ({ where }: { where: { slug?: string } }) =>
        where.slug === undefined || where.slug === 'aasb' ? { id: 1n } : null,
      ),
    },
    user: {
      findMany: vi.fn(async () => [{ id: 2n, full_name: 'Manager' }]),
    },
    role: {
      findMany: vi.fn(async ({ where }: { where?: { code?: { in: string[] } } }) => {
        const list = [
          { code: 'manager', name_en: 'Manager' },
          { code: 'adjuster', name_en: 'Adjuster' },
        ];
        const wanted = where?.code?.in;
        return wanted ? list.filter((role) => wanted.includes(role.code)) : list;
      }),
    },
    branch: {
      findMany: vi.fn(async ({ where }: { where?: { id?: { in: bigint[] } } }) => {
        const list = [{ id: 10n, code: 'KL', name: 'Kuala Lumpur', is_active: true }];
        const wanted = where?.id?.in;
        return wanted ? list.filter((branch) => wanted.includes(branch.id)) : list;
      }),
    },
    bulletin: {
      count: vi.fn(async () => rows.length),
      findMany: vi.fn(async () => rows),
      findFirst: vi.fn(async ({ where }: { where: { id: bigint } }) => rows.find((row) => row.id === where.id) ?? null),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = bulletin({ id: nextId, ...data, updated_at: NOW });
        nextId += 1n;
        rows.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: bigint }; data: Record<string, unknown> }) => {
        const row = rows.find((entry) => entry.id === where.id);
        if (!row) throw new Error('missing row');
        Object.assign(row, data, { updated_at: NOW });
        return row;
      }),
    },
    auditEvent: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        audits.push(data);
        return data;
      }),
    },
  };

  return { prisma: prisma as unknown as PrismaClient, rows, audits, calls: prisma };
}

function serviceFor(rows: ReturnType<typeof bulletin>[]) {
  const fake = fakePrisma(rows);
  const service = createBulletinService(fake.prisma, logger, { now: () => NOW });
  return { service, ...fake };
}

describe('bulletin service', () => {
  it('lists every bulletin for an admin with its derived status and creator', async () => {
    const { service } = serviceFor([
      bulletin({ id: 1n, title: 'Live' }),
      bulletin({ id: 2n, title: 'Future', starts_at: new Date('2026-12-01T00:00:00.000Z') }),
      bulletin({ id: 3n, title: 'Old', expires_at: new Date('2026-11-01T00:00:00.000Z') }),
      bulletin({ id: 4n, title: 'Off', is_active: false }),
    ]);

    const page = await service.adminList(auth, { page: 1, page_size: 25 });

    expect(page.meta.total).toBe(4);
    expect(page.data.map((row) => [row.title, row.status, row.creator_name])).toEqual([
      ['Live', 'ACTIVE', 'Manager'],
      ['Future', 'SCHEDULED', 'Manager'],
      ['Old', 'EXPIRED', 'Manager'],
      ['Off', 'INACTIVE', 'Manager'],
    ]);
  });

  it('shows only the everyone bulletins on the public sign-in feed', async () => {
    const { service } = serviceFor([
      bulletin({ id: 1n, title: 'Everyone' }),
      bulletin({ id: 2n, title: 'Managers', audience_roles: ['manager'] }),
      bulletin({ id: 3n, title: 'Kuala Lumpur', audience_branch_ids: [10] }),
    ]);

    const feed = await service.publicFeed();

    expect(feed.map((row) => row.title)).toEqual(['Everyone']);
    expect(feed[0]).not.toHaveProperty('audience_roles');
    expect(feed[0]).not.toHaveProperty('created_by');
  });

  it('scopes the workspace feed to the signed-in roles and branches', async () => {
    const { service } = serviceFor([
      bulletin({ id: 1n, title: 'Everyone' }),
      bulletin({ id: 2n, title: 'Managers', audience_roles: ['manager'] }),
      bulletin({ id: 3n, title: 'Adjusters', audience_roles: ['adjuster'] }),
      bulletin({ id: 4n, title: 'Kuala Lumpur', audience_branch_ids: [10] }),
      bulletin({ id: 5n, title: 'Penang', audience_branch_ids: [11] }),
      bulletin({ id: 6n, title: 'Managers in KL', audience_roles: ['manager'], audience_branch_ids: [10] }),
    ]);

    const feed = await service.workspaceFeed(auth);

    expect(feed.map((row) => row.title)).toEqual(['Everyone', 'Managers', 'Kuala Lumpur', 'Managers in KL']);
  });

  it('creates a notice, normalises its audience and writes the audit event', async () => {
    const { service, rows, audits } = serviceFor([]);
    const input = AdminBulletinCreateSchema.parse({
      title: 'Office closed',
      body: 'The office is closed on Friday.',
      severity: 'warning',
      audience_roles: ['manager', 'manager'],
      audience_branch_ids: [10, 10],
    });

    const created = await service.adminCreate(auth, input, context);

    expect(created).toMatchObject({ title: 'Office closed', severity: 'warning', status: 'ACTIVE' });
    expect(rows[0]?.audience_roles).toEqual(['manager']);
    expect(rows[0]?.audience_branch_ids).toEqual([10]);
    expect(audits).toContainEqual(
      expect.objectContaining({ action: 'ADMIN_BULLETIN_CREATED', entity_type: 'bulletin', entity_id: 100n }),
    );
  });

  it('rejects a branch that is not in the tenant', async () => {
    const { service } = serviceFor([]);
    const input = AdminBulletinCreateSchema.parse({
      title: 'Office closed',
      body: 'The office is closed on Friday.',
      audience_branch_ids: [99],
    });

    await expect(service.adminCreate(auth, input, context)).rejects.toMatchObject({
      code: 'BUSINESS_RULE_VIOLATION',
    });
  });

  it('deactivates through the update path and audits the transition', async () => {
    const { service, audits } = serviceFor([bulletin({ id: 7n })]);

    const updated = await service.adminUpdate(auth, 7n, { is_active: false }, context);

    expect(updated.status).toBe('INACTIVE');
    expect(audits).toContainEqual(
      expect.objectContaining({
        action: 'ADMIN_BULLETIN_DEACTIVATED',
        entity_id: 7n,
        before: expect.objectContaining({ is_active: true }),
        after: expect.objectContaining({ is_active: false }),
      }),
    );
  });

  it('refuses a merged window whose expiry precedes its start', async () => {
    const { service } = serviceFor([bulletin({ starts_at: new Date('2026-12-02T00:00:00.000Z') })]);

    await expect(
      service.adminUpdate(auth, 1n, { expires_at: '2026-12-01T00:00:00.000Z' }, context),
    ).rejects.toMatchObject({ code: 'BUSINESS_RULE_VIOLATION' });
  });

  it('returns the role and branch pickers for the admin dialog', async () => {
    const { service } = serviceFor([]);

    const reference = await service.adminReference(auth);

    expect(reference.roles).toEqual([
      { code: 'manager', name: 'Manager' },
      { code: 'adjuster', name: 'Adjuster' },
    ]);
    expect(reference.branches).toEqual([{ id: 10, code: 'KL', name: 'Kuala Lumpur', is_active: true }]);
  });
});

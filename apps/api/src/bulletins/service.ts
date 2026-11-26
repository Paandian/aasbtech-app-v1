import { bulletinWindowProblem } from '@aasb/contracts';

import { recordAdminAudit } from '../admin/audit.js';
import { AppError } from '../http/errors.js';

import type { AdminRequestContext } from '../admin/users.js';
import type { AuthContext } from '../auth/context.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type {
  AdminBulletin,
  AdminBulletinCreate,
  AdminBulletinListQuery,
  AdminBulletinPage,
  AdminBulletinReference,
  AdminBulletinStatus,
  AdminBulletinUpdate,
  BulletinFeedItem,
  BulletinSeverity,
} from '@aasb/contracts';
import type { Logger } from 'pino';

/**
 * ADM-7 bulletins. The same table feeds three surfaces: the admin list, the public sign-in board and the signed-in
 * workspace. The first sees the author and audience; the other two never do. Nothing is hard-deleted, and a notice only
 * shows while it is active and inside its window.
 */
export type BulletinService = {
  adminList(auth: AuthContext, query: AdminBulletinListQuery): Promise<AdminBulletinPage>;
  adminDetail(auth: AuthContext, id: bigint): Promise<AdminBulletin>;
  adminCreate(auth: AuthContext, input: AdminBulletinCreate, context: AdminRequestContext): Promise<AdminBulletin>;
  adminUpdate(
    auth: AuthContext,
    id: bigint,
    input: AdminBulletinUpdate,
    context: AdminRequestContext,
  ): Promise<AdminBulletin>;
  adminReference(auth: AuthContext): Promise<AdminBulletinReference>;
  publicFeed(slug?: string): Promise<BulletinFeedItem[]>;
  workspaceFeed(auth: AuthContext): Promise<BulletinFeedItem[]>;
};

const BULLETIN_SELECT = {
  id: true,
  tenant_id: true,
  title: true,
  body: true,
  severity: true,
  audience_roles: true,
  audience_branch_ids: true,
  starts_at: true,
  expires_at: true,
  is_active: true,
  created_by: true,
  created_at: true,
  updated_at: true,
} satisfies Prisma.BulletinSelect;

type BulletinRow = Prisma.BulletinGetPayload<{ select: typeof BULLETIN_SELECT }>;

function rolesOf(value: Prisma.JsonValue | null): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}

function branchesOf(value: Prisma.JsonValue | null): number[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => Number(entry)).filter((entry) => Number.isSafeInteger(entry) && entry > 0);
}

function statusOf(row: BulletinRow, now: Date): AdminBulletinStatus {
  if (!row.is_active) return 'INACTIVE';
  if (row.starts_at && row.starts_at > now) return 'SCHEDULED';
  if (row.expires_at && row.expires_at <= now) return 'EXPIRED';
  return 'ACTIVE';
}

function toAdmin(row: BulletinRow, now: Date, creatorName: string | null): AdminBulletin {
  return {
    id: Number(row.id),
    title: row.title,
    body: row.body,
    severity: row.severity as BulletinSeverity,
    status: statusOf(row, now),
    audience_roles: rolesOf(row.audience_roles) as AdminBulletin['audience_roles'],
    audience_branch_ids: branchesOf(row.audience_branch_ids),
    starts_at: row.starts_at?.toISOString() ?? null,
    expires_at: row.expires_at?.toISOString() ?? null,
    is_active: row.is_active,
    created_by: row.created_by === null ? null : Number(row.created_by),
    creator_name: creatorName,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
}

function toFeedItem(row: BulletinRow): BulletinFeedItem {
  return {
    id: Number(row.id),
    title: row.title,
    body: row.body,
    severity: row.severity as BulletinSeverity,
    starts_at: row.starts_at?.toISOString() ?? null,
    expires_at: row.expires_at?.toISOString() ?? null,
  };
}

function statusWhere(status: AdminBulletinStatus, now: Date): Prisma.BulletinWhereInput {
  switch (status) {
    case 'INACTIVE':
      return { is_active: false };
    case 'SCHEDULED':
      return { is_active: true, starts_at: { gt: now } };
    case 'EXPIRED':
      return { is_active: true, expires_at: { lte: now } };
    case 'ACTIVE':
      return {
        is_active: true,
        AND: [
          { OR: [{ starts_at: null }, { starts_at: { lte: now } }] },
          { OR: [{ expires_at: null }, { expires_at: { gt: now } }] },
        ],
      };
  }
}

function activeWindow(now: Date): Prisma.BulletinWhereInput {
  return {
    is_active: true,
    AND: [
      { OR: [{ starts_at: null }, { starts_at: { lte: now } }] },
      { OR: [{ expires_at: null }, { expires_at: { gt: now } }] },
    ],
  };
}

function matchesAudience(row: BulletinRow, roles: readonly string[], branchIds: ReadonlySet<number>): boolean {
  const audienceRoles = rolesOf(row.audience_roles);
  if (audienceRoles.length > 0 && !audienceRoles.some((role) => roles.includes(role))) return false;

  const audienceBranches = branchesOf(row.audience_branch_ids);
  if (audienceBranches.length > 0 && !audienceBranches.some((branch) => branchIds.has(branch))) return false;

  return true;
}

function emptyAudience(row: BulletinRow): boolean {
  return rolesOf(row.audience_roles).length === 0 && branchesOf(row.audience_branch_ids).length === 0;
}

export function createBulletinService(
  prisma: PrismaClient,
  logger: Logger,
  options: { now?: () => Date } = {},
): BulletinService {
  const now = options.now ?? (() => new Date());

  async function findTenantId(slug?: string): Promise<bigint> {
    const tenant = await prisma.tenant.findFirst({
      where: slug ? { slug, status: 'ACTIVE' } : { status: 'ACTIVE' },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    if (!tenant) throw AppError.notFound('Tenant not found');
    return tenant.id;
  }

  async function findBulletin(auth: AuthContext, id: bigint): Promise<BulletinRow> {
    const row = await prisma.bulletin.findFirst({
      where: { id, tenant_id: auth.tenant_id },
      select: BULLETIN_SELECT,
    });
    if (!row) throw AppError.notFound('Bulletin not found');
    return row;
  }

  async function creatorNames(rows: BulletinRow[], tenantId: bigint): Promise<Map<bigint, string>> {
    const ids = [...new Set(rows.map((row) => row.created_by).filter((id): id is bigint => id !== null))];
    if (ids.length === 0) return new Map();

    const users = await prisma.user.findMany({
      where: { tenant_id: tenantId, id: { in: ids } },
      select: { id: true, full_name: true },
    });
    return new Map(users.map((user) => [user.id, user.full_name]));
  }

  async function validateAudience(
    auth: AuthContext,
    roles: readonly string[] | undefined,
    branchIds: readonly number[] | undefined,
  ): Promise<void> {
    if (roles && roles.length > 0) {
      const wanted = [...new Set(roles)];
      const found = await prisma.role.findMany({
        where: { tenant_id: auth.tenant_id, code: { in: wanted } },
        select: { code: true },
      });
      if (found.length !== wanted.length) {
        throw AppError.businessRule('One or more selected roles are not in this tenant');
      }
    }

    if (branchIds && branchIds.length > 0) {
      const wanted = [...new Set(branchIds)];
      const found = await prisma.branch.findMany({
        where: { tenant_id: auth.tenant_id, deleted_at: null, id: { in: wanted.map((id) => BigInt(id)) } },
        select: { id: true },
      });
      if (found.length !== wanted.length) {
        throw AppError.businessRule('One or more selected branches are not in this tenant');
      }
    }
  }

  function audienceJson(values: readonly (string | number)[] | undefined): Prisma.InputJsonValue {
    return values ? [...new Set(values)] : [];
  }

  return {
    async adminList(auth, query) {
      const at = now();
      const where: Prisma.BulletinWhereInput = { tenant_id: auth.tenant_id };
      if (query.severity) where.severity = query.severity;
      if (query.q) where.OR = [{ title: { contains: query.q } }, { body: { contains: query.q } }];
      if (query.status) where.AND = [statusWhere(query.status, at)];

      const [total, rows] = await Promise.all([
        prisma.bulletin.count({ where }),
        prisma.bulletin.findMany({
          where,
          orderBy: { updated_at: 'desc' },
          skip: (query.page - 1) * query.page_size,
          take: query.page_size,
          select: BULLETIN_SELECT,
        }),
      ]);

      const names = await creatorNames(rows, auth.tenant_id);
      return {
        data: rows.map((row) => toAdmin(row, at, row.created_by === null ? null : (names.get(row.created_by) ?? null))),
        meta: { page: query.page, page_size: query.page_size, total },
      };
    },

    async adminDetail(auth, id) {
      const row = await findBulletin(auth, id);
      const names = await creatorNames([row], auth.tenant_id);
      return toAdmin(row, now(), row.created_by === null ? null : (names.get(row.created_by) ?? null));
    },

    async adminCreate(auth, input, context) {
      await validateAudience(auth, input.audience_roles, input.audience_branch_ids);

      const row = await prisma.bulletin.create({
        data: {
          tenant_id: auth.tenant_id,
          title: input.title,
          body: input.body,
          severity: input.severity,
          audience_roles: audienceJson(input.audience_roles),
          audience_branch_ids: audienceJson(input.audience_branch_ids),
          starts_at: input.starts_at ? new Date(input.starts_at) : null,
          expires_at: input.expires_at ? new Date(input.expires_at) : null,
          is_active: input.is_active,
          created_by: auth.user_id,
        },
        select: BULLETIN_SELECT,
      });

      const after = toAdmin(row, now(), null);
      await recordAdminAudit(prisma, logger, {
        tenant_id: auth.tenant_id,
        actor_user_id: auth.user_id,
        action: 'ADMIN_BULLETIN_CREATED',
        entity_type: 'bulletin',
        entity_id: row.id,
        ip: context.ip,
        user_agent: context.user_agent,
        after,
      });
      return after;
    },

    async adminUpdate(auth, id, input, context) {
      const current = await findBulletin(auth, id);
      await validateAudience(auth, input.audience_roles, input.audience_branch_ids);

      const beforeNames = await creatorNames([current], auth.tenant_id);
      const before = toAdmin(
        current,
        now(),
        current.created_by === null ? null : (beforeNames.get(current.created_by) ?? null),
      );

      const starts =
        input.starts_at === undefined ? current.starts_at : input.starts_at ? new Date(input.starts_at) : null;
      const expires =
        input.expires_at === undefined ? current.expires_at : input.expires_at ? new Date(input.expires_at) : null;
      const problem = bulletinWindowProblem(starts?.toISOString(), expires?.toISOString());
      if (problem) throw AppError.businessRule(problem);

      const action =
        current.is_active && input.is_active === false
          ? 'ADMIN_BULLETIN_DEACTIVATED'
          : !current.is_active && input.is_active === true
            ? 'ADMIN_BULLETIN_ACTIVATED'
            : 'ADMIN_BULLETIN_UPDATED';

      const row = await prisma.bulletin.update({
        where: { id: current.id },
        data: {
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.body === undefined ? {} : { body: input.body }),
          ...(input.severity === undefined ? {} : { severity: input.severity }),
          ...(input.audience_roles === undefined ? {} : { audience_roles: audienceJson(input.audience_roles) }),
          ...(input.audience_branch_ids === undefined
            ? {}
            : { audience_branch_ids: audienceJson(input.audience_branch_ids) }),
          ...(input.starts_at === undefined ? {} : { starts_at: starts }),
          ...(input.expires_at === undefined ? {} : { expires_at: expires }),
          ...(input.is_active === undefined ? {} : { is_active: input.is_active }),
        },
        select: BULLETIN_SELECT,
      });

      const after = toAdmin(row, now(), row.created_by === null ? null : (beforeNames.get(row.created_by) ?? null));
      await recordAdminAudit(prisma, logger, {
        tenant_id: auth.tenant_id,
        actor_user_id: auth.user_id,
        action,
        entity_type: 'bulletin',
        entity_id: row.id,
        ip: context.ip,
        user_agent: context.user_agent,
        before,
        after,
      });
      return after;
    },

    async adminReference(auth) {
      const [roles, branches] = await Promise.all([
        prisma.role.findMany({
          where: { tenant_id: auth.tenant_id },
          orderBy: { name_en: 'asc' },
          select: { code: true, name_en: true },
        }),
        prisma.branch.findMany({
          where: { tenant_id: auth.tenant_id, deleted_at: null },
          orderBy: { name: 'asc' },
          select: { id: true, code: true, name: true, is_active: true },
        }),
      ]);

      return {
        roles: roles.map((role) => ({
          code: role.code as AdminBulletinReference['roles'][number]['code'],
          name: role.name_en,
        })),
        branches: branches.map((branch) => ({
          id: Number(branch.id),
          code: branch.code,
          name: branch.name,
          is_active: branch.is_active,
        })),
      };
    },

    async publicFeed(slug) {
      const tenantId = await findTenantId(slug);
      const rows = await prisma.bulletin.findMany({
        where: { tenant_id: tenantId, ...activeWindow(now()) },
        orderBy: { created_at: 'desc' },
        take: 20,
        select: BULLETIN_SELECT,
      });
      return rows.filter(emptyAudience).map(toFeedItem);
    },

    async workspaceFeed(auth) {
      const rows = await prisma.bulletin.findMany({
        where: { tenant_id: auth.tenant_id, ...activeWindow(now()) },
        orderBy: { created_at: 'desc' },
        take: 20,
        select: BULLETIN_SELECT,
      });
      const branches = new Set(auth.branch_ids.map((id) => Number(id)));
      return rows.filter((row) => matchesAudience(row, auth.roles, branches)).map(toFeedItem);
    },
  };
}

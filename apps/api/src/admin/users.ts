import { randomBytes } from 'node:crypto';

import { hashPassword } from '../auth/password.js';
import { createSecretBox } from '../crypto/secret-box.js';
import { AppError } from '../http/errors.js';

import { recordAdminAudit } from './audit.js';

import type { AuthContext } from '../auth/context.js';
import type { AuthService } from '../auth/service.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type { AdminAuditAction } from './audit.js';
import type {
  AdminRole,
  AdminUser,
  AdminUserCreate,
  AdminUserListQuery,
  AdminUserReference,
  AdminUserUpdate,
} from '@aasb/contracts';
import type { Logger } from 'pino';

export type AdminRequestContext = {
  ip: string | undefined;
  user_agent: string | undefined;
};

export type AdminUserService = {
  list(
    auth: AuthContext,
    query: AdminUserListQuery,
  ): Promise<{ data: AdminUser[]; meta: { page: number; page_size: number; total: number } }>;
  get(auth: AuthContext, id: bigint): Promise<AdminUser>;
  reference(auth: AuthContext): Promise<AdminUserReference>;
  roles(auth: AuthContext): Promise<AdminRole[]>;
  create(
    auth: AuthContext,
    input: AdminUserCreate,
    context: AdminRequestContext,
  ): Promise<{ data: AdminUser; meta: { invitation_sent: boolean } }>;
  update(auth: AuthContext, id: bigint, patch: AdminUserUpdate, context: AdminRequestContext): Promise<AdminUser>;
  setStatus(auth: AuthContext, id: bigint, isActive: boolean, context: AdminRequestContext): Promise<AdminUser>;
  sendReset(auth: AuthContext, id: bigint, context: AdminRequestContext): Promise<boolean>;
  resetMfa(auth: AuthContext, id: bigint, context: AdminRequestContext): Promise<void>;
};

/**
 * Roles that would otherwise give a user no branch at all. The V3 rule: a branch clerk or branch manager must be posted
 * somewhere; a role with tenant-wide read does not need one.
 */
export const BRANCH_SCOPED_ROLES = ['branchclerk', 'branchmanager'] as const;

export function hasSuperAdmin(roles: readonly string[]): boolean {
  return roles.includes('super_admin');
}

/** Only a super administrator may grant or remove the super administrator role. */
export function assertSuperAdminGrantAllowed(callerRoles: readonly string[], requestedRoles: readonly string[]): void {
  if (requestedRoles.includes('super_admin') && !hasSuperAdmin(callerRoles)) {
    throw AppError.forbidden('Only a super administrator can grant the super administrator role');
  }
}

/** A non-super administrator can neither edit nor deactivate a super administrator. */
export function assertTargetManageable(callerRoles: readonly string[], targetRoles: readonly string[]): void {
  if (hasSuperAdmin(targetRoles) && !hasSuperAdmin(callerRoles)) {
    throw AppError.forbidden('Only a super administrator can manage a super administrator');
  }
}

export function assertBranchScope(roleCodes: readonly string[], branchIds: readonly number[]): void {
  if (branchIds.length > 0) return;
  if (roleCodes.some((code) => (BRANCH_SCOPED_ROLES as readonly string[]).includes(code))) {
    throw AppError.businessRule('Branch Clerk and Branch Manager need at least one branch');
  }
}

export function assertNotSelfDeactivation(callerId: bigint, targetId: bigint, nextActive: boolean): void {
  if (callerId === targetId && !nextActive) {
    throw AppError.businessRule('You cannot deactivate your own account');
  }
}

/**
 * `otherActiveSupers` counts every other active super administrator. When the target is the last one and the change
 * removes that role or deactivates the account, the tenant would be left with no one able to manage the system.
 */
export function assertLastSuperAdmin(input: {
  otherActiveSupers: number;
  targetHasSuperAdmin: boolean;
  nextHasSuperAdmin: boolean;
  nextActive: boolean;
}): void {
  // The question is whether the target still counts as an active super administrator after the change, not whether
  // either half of that is true on its own: losing the role OR being deactivated both remove the last one.
  const remainsActiveSuper = input.nextActive && input.nextHasSuperAdmin;
  if (!input.targetHasSuperAdmin || remainsActiveSuper) return;
  if (input.otherActiveSupers <= 0) {
    throw AppError.businessRule('At least one active super administrator must remain');
  }
}

const USER_SELECT = {
  id: true,
  username: true,
  full_name: true,
  email: true,
  phone: true,
  position: true,
  employee_id: true,
  user_code: true,
  is_active: true,
  mfa_enabled: true,
  last_seen_at: true,
  nric_enc: true,
  created_at: true,
  updated_at: true,
  user_roles: { select: { role: { select: { code: true } } } },
  user_branches: { select: { branch: { select: { id: true, code: true, name: true } } } },
  user_departments: { select: { department: { select: { id: true, code: true, name: true } } } },
} satisfies Prisma.UserSelect;

type UserRow = {
  id: bigint;
  username: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  position: string | null;
  employee_id: string | null;
  user_code: string | null;
  is_active: boolean;
  mfa_enabled: boolean;
  last_seen_at: Date | null;
  nric_enc: string | null;
  created_at: Date;
  updated_at: Date;
  user_roles: Array<{ role: { code: string } }>;
  user_branches: Array<{ branch: { id: bigint; code: string; name: string } }>;
  user_departments: Array<{ department: { id: bigint; code: string; name: string } }>;
};

const SORT_FIELDS = {
  username: 'username',
  full_name: 'full_name',
  email: 'email',
  active: 'is_active',
  last_seen: 'last_seen_at',
  created: 'created_at',
  updated: 'updated_at',
} as const satisfies Record<string, keyof Prisma.UserOrderByWithRelationInput>;

function orderByFor(sort: string): Prisma.UserOrderByWithRelationInput[] {
  const descending = sort.startsWith('-');
  const key = descending ? sort.slice(1) : sort;
  const field = (SORT_FIELDS as Record<string, keyof Prisma.UserOrderByWithRelationInput>)[key] ?? 'username';
  return [{ [field]: descending ? 'desc' : 'asc' }, { id: 'asc' }] as Prisma.UserOrderByWithRelationInput[];
}

function toAdminUser(row: UserRow): AdminUser {
  return {
    id: Number(row.id),
    username: row.username,
    full_name: row.full_name,
    email: row.email,
    phone: row.phone,
    position: row.position,
    employee_id: row.employee_id,
    user_code: row.user_code,
    is_active: row.is_active,
    mfa_enabled: row.mfa_enabled,
    last_seen_at: row.last_seen_at?.toISOString() ?? null,
    roles: row.user_roles.map((entry) => entry.role.code as AdminUser['roles'][number]),
    branches: row.user_branches.map((entry) => ({
      id: Number(entry.branch.id),
      code: entry.branch.code,
      name: entry.branch.name,
    })),
    departments: row.user_departments.map((entry) => ({
      id: Number(entry.department.id),
      code: entry.department.code,
      name: entry.department.name,
    })),
    nric_on_file: row.nric_enc !== null,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
}

function nullableText(value: string | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

/**
 * The user module. It owns the account lifecycle rules; the route file owns HTTP and the permission guard.
 * Passwords are never accepted here: creation issues an invite through the auth service.
 */
export function createAdminUserService(
  prisma: PrismaClient,
  deps: { logger: Logger; encryptionKey: string; auth: AuthService },
): AdminUserService {
  const secretBox = createSecretBox(deps.encryptionKey);

  async function fetchById(tenantId: bigint, id: bigint): Promise<AdminUser | null> {
    const row = (await prisma.user.findFirst({
      where: { id, tenant_id: tenantId, deleted_at: null },
      select: USER_SELECT,
    })) as UserRow | null;
    return row ? toAdminUser(row) : null;
  }

  async function requireUser(tenantId: bigint, id: bigint): Promise<AdminUser> {
    const user = await fetchById(tenantId, id);
    if (!user) throw AppError.notFound('User not found');
    return user;
  }

  async function resolveRoles(
    tenantId: bigint,
    codes: readonly AdminUser['roles'][number][],
  ): Promise<Array<{ id: bigint; code: string }>> {
    const wanted = unique(codes);
    const roles = await prisma.role.findMany({
      where: { tenant_id: tenantId, code: { in: wanted } },
      select: { id: true, code: true },
    });
    if (roles.length !== wanted.length) {
      throw AppError.businessRule('One or more selected roles are not available to this tenant');
    }
    return roles;
  }

  async function resolveScope(
    tenantId: bigint,
    branchIds: readonly number[],
    departmentIds: readonly number[],
  ): Promise<{ branchIds: bigint[]; departmentIds: bigint[] }> {
    const wantedBranches = unique(branchIds).map((id) => BigInt(id));
    const wantedDepartments = unique(departmentIds).map((id) => BigInt(id));

    const [branches, departments] = await Promise.all([
      wantedBranches.length === 0
        ? Promise.resolve([])
        : prisma.branch.findMany({
            where: { tenant_id: tenantId, id: { in: wantedBranches }, deleted_at: null },
            select: { id: true },
          }),
      wantedDepartments.length === 0
        ? Promise.resolve([])
        : prisma.department.findMany({
            where: { tenant_id: tenantId, id: { in: wantedDepartments }, deleted_at: null },
            select: { id: true },
          }),
    ]);

    if (branches.length !== wantedBranches.length) {
      throw AppError.businessRule('One or more selected branches are not available to this tenant');
    }
    if (departments.length !== wantedDepartments.length) {
      throw AppError.businessRule('One or more selected departments are not available to this tenant');
    }

    return { branchIds: wantedBranches, departmentIds: wantedDepartments };
  }

  async function countOtherActiveSupers(tenantId: bigint, excludeId: bigint): Promise<number> {
    return prisma.user.count({
      where: {
        tenant_id: tenantId,
        id: { not: excludeId },
        is_active: true,
        deleted_at: null,
        user_roles: { some: { role: { code: 'super_admin' } } },
      },
    });
  }

  async function assertUniqueIdentity(
    tenantId: bigint,
    username: string,
    email: string,
    excludeId: bigint | null,
  ): Promise<void> {
    const clash = await prisma.user.findFirst({
      where: {
        tenant_id: tenantId,
        OR: [{ username }, { email }],
        ...(excludeId === null ? {} : { id: { not: excludeId } }),
      },
      select: { username: true, email: true },
    });

    if (!clash) return;
    const field = clash.username === username ? 'Username' : 'Email';
    throw new AppError('DUPLICATE', `${field} is already in use in this tenant`);
  }

  async function writeAudit(
    auth: AuthContext,
    context: AdminRequestContext,
    action: AdminAuditAction,
    entityId: bigint,
    payload: { before?: Record<string, unknown>; after?: Record<string, unknown> },
  ): Promise<void> {
    await recordAdminAudit(prisma, deps.logger, {
      tenant_id: auth.tenant_id,
      actor_user_id: auth.user_id,
      action,
      entity_type: 'user',
      entity_id: entityId,
      ip: context.ip,
      user_agent: context.user_agent,
      ...payload,
    });
  }

  return {
    async list(auth, query) {
      const where: Prisma.UserWhereInput = { tenant_id: auth.tenant_id, deleted_at: null };

      if (query.q) {
        where.OR = [
          { username: { contains: query.q } },
          { full_name: { contains: query.q } },
          { email: { contains: query.q } },
        ];
      }
      if (query.role) where.user_roles = { some: { role: { code: query.role } } };
      if (query.branch_id !== undefined) where.user_branches = { some: { branch_id: BigInt(query.branch_id) } };
      if (query.department_id !== undefined) {
        where.user_departments = { some: { department_id: BigInt(query.department_id) } };
      }
      if (query.active !== undefined) where.is_active = query.active === 'true';

      const [total, rows] = await prisma.$transaction([
        prisma.user.count({ where }),
        prisma.user.findMany({
          where,
          select: USER_SELECT,
          orderBy: orderByFor(query.sort),
          skip: (query.page - 1) * query.page_size,
          take: query.page_size,
        }),
      ]);

      return {
        data: (rows as UserRow[]).map(toAdminUser),
        meta: { page: query.page, page_size: query.page_size, total },
      };
    },

    async get(auth, id) {
      return requireUser(auth.tenant_id, id);
    },

    async reference(auth) {
      const [branches, departments] = await Promise.all([
        prisma.branch.findMany({
          where: { tenant_id: auth.tenant_id, deleted_at: null },
          orderBy: { name: 'asc' },
          select: { id: true, code: true, name: true, is_active: true },
        }),
        prisma.department.findMany({
          where: { tenant_id: auth.tenant_id, deleted_at: null },
          orderBy: { name: 'asc' },
          select: { id: true, code: true, name: true, is_active: true },
        }),
      ]);

      return {
        branches: branches.map((row) => ({
          id: Number(row.id),
          code: row.code,
          name: row.name,
          is_active: row.is_active,
        })),
        departments: departments.map((row) => ({
          id: Number(row.id),
          code: row.code,
          name: row.name,
          is_active: row.is_active,
        })),
      };
    },

    async roles(auth) {
      const roles = await prisma.role.findMany({
        where: { tenant_id: auth.tenant_id },
        orderBy: { name_en: 'asc' },
        select: {
          id: true,
          code: true,
          name_en: true,
          name_ms: true,
          is_system: true,
          role_permissions: { select: { permission: { select: { code: true } } } },
        },
      });

      const visible = hasSuperAdmin(auth.roles) ? roles : roles.filter((role) => role.code !== 'super_admin');

      return visible.map((role) => ({
        id: Number(role.id),
        code: role.code as AdminRole['code'],
        name_en: role.name_en,
        name_ms: role.name_ms,
        is_system: role.is_system,
        permissions: role.role_permissions.map((entry) => entry.permission.code as AdminRole['permissions'][number]),
      }));
    },

    async create(auth, input, context) {
      const roleCodes = unique(input.role_codes);
      assertSuperAdminGrantAllowed(auth.roles, roleCodes);
      assertBranchScope(roleCodes, input.branch_ids);

      const [roles, scope] = await Promise.all([
        resolveRoles(auth.tenant_id, roleCodes),
        resolveScope(auth.tenant_id, input.branch_ids, input.department_ids),
      ]);

      const username = input.username.trim();
      const email = input.email.trim().toLowerCase();
      await assertUniqueIdentity(auth.tenant_id, username, email, null);

      const nric = input.nric?.trim() ?? '';
      // The account is unusable until the invite link is used: a random password nobody knows is hashed and discarded.
      const passwordHash = await hashPassword(randomBytes(32).toString('base64url'));

      const createdId = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            tenant_id: auth.tenant_id,
            username,
            full_name: input.full_name.trim(),
            email,
            password_hash: passwordHash,
            phone: nullableText(input.phone) ?? null,
            position: nullableText(input.position) ?? null,
            employee_id: nullableText(input.employee_id) ?? null,
            user_code: nullableText(input.user_code) ?? null,
            is_active: true,
            user_roles: { create: roles.map((role) => ({ role_id: role.id })) },
            user_branches: { create: scope.branchIds.map((branchId) => ({ branch_id: branchId })) },
            user_departments: { create: scope.departmentIds.map((departmentId) => ({ department_id: departmentId })) },
          },
          select: { id: true },
        });

        if (nric.length > 0) {
          await tx.user.update({
            where: { id: created.id },
            data: { nric_enc: secretBox.seal(nric, `nric:${created.id}`) },
          });
        }

        return created.id;
      });

      await writeAudit(auth, context, 'ADMIN_USER_CREATED', createdId, {
        after: {
          username,
          full_name: input.full_name.trim(),
          email,
          roles: roleCodes,
          branch_count: scope.branchIds.length,
          department_count: scope.departmentIds.length,
          nric_on_file: nric.length > 0,
        },
      });

      const invitationSent = await deps.auth.sendPasswordResetLink(createdId);
      if (invitationSent) {
        await writeAudit(auth, context, 'ADMIN_USER_INVITED', createdId, { after: { channel: 'email' } });
      }

      return { data: await requireUser(auth.tenant_id, createdId), meta: { invitation_sent: invitationSent } };
    },

    async update(auth, id, patch, context) {
      return updateInternal(auth, id, patch, context, 'ADMIN_USER_UPDATED');
    },

    async setStatus(auth, id, isActive, context) {
      return updateInternal(
        auth,
        id,
        { is_active: isActive },
        context,
        isActive ? 'ADMIN_USER_ACTIVATED' : 'ADMIN_USER_DEACTIVATED',
      );
    },

    async sendReset(auth, id, context) {
      const target = await prisma.user.findFirst({
        where: { id, tenant_id: auth.tenant_id, deleted_at: null },
        select: { id: true, is_active: true, user_roles: { select: { role: { select: { code: true } } } } },
      });
      if (!target) throw AppError.notFound('User not found');

      assertTargetManageable(
        auth.roles,
        target.user_roles.map((entry) => entry.role.code),
      );
      if (!target.is_active) throw AppError.businessRule('Reactivate the account before sending a reset link');

      const sent = await deps.auth.sendPasswordResetLink(target.id);
      if (sent) {
        await writeAudit(auth, context, 'ADMIN_USER_PASSWORD_RESET', target.id, { after: { channel: 'email' } });
      }
      return sent;
    },

    async resetMfa(auth, id, context) {
      if (!hasSuperAdmin(auth.roles)) {
        throw AppError.forbidden('Only a super administrator can reset two-factor authentication');
      }

      const target = await prisma.user.findFirst({
        where: { id, tenant_id: auth.tenant_id, deleted_at: null },
        select: { id: true, mfa_enabled: true },
      });
      if (!target) throw AppError.notFound('User not found');

      await prisma.$transaction([
        prisma.user.update({
          where: { id: target.id },
          data: { mfa_enabled: false, mfa_secret_enc: null },
        }),
        prisma.mfaRecoveryCode.deleteMany({ where: { user_id: target.id } }),
        // A stolen second factor is a security event: end every session that may have been opened with it.
        prisma.refreshToken.updateMany({
          where: { user_id: target.id, revoked_at: null },
          data: { revoked_at: new Date() },
        }),
      ]);

      await writeAudit(auth, context, 'ADMIN_USER_MFA_RESET', target.id, {
        before: { mfa_enabled: target.mfa_enabled },
        after: { mfa_enabled: false },
      });
    },
  };

  async function updateInternal(
    auth: AuthContext,
    id: bigint,
    patch: AdminUserUpdate,
    context: AdminRequestContext,
    action: AdminAuditAction,
  ): Promise<AdminUser> {
    const target = (await prisma.user.findFirst({
      where: { id, tenant_id: auth.tenant_id, deleted_at: null },
      select: {
        id: true,
        username: true,
        full_name: true,
        email: true,
        is_active: true,
        user_roles: { select: { role: { select: { code: true } } } },
        user_branches: { select: { branch_id: true } },
        user_departments: { select: { department_id: true } },
      },
    })) as {
      id: bigint;
      username: string;
      full_name: string;
      email: string | null;
      is_active: boolean;
      user_roles: Array<{ role: { code: string } }>;
      user_branches: Array<{ branch_id: bigint }>;
      user_departments: Array<{ department_id: bigint }>;
    } | null;

    if (!target) throw AppError.notFound('User not found');

    const targetRoles = target.user_roles.map((entry) => entry.role.code);
    assertTargetManageable(auth.roles, targetRoles);

    if (patch.role_codes !== undefined) assertSuperAdminGrantAllowed(auth.roles, patch.role_codes);

    const nextRoles = unique(patch.role_codes ?? (targetRoles as AdminUser['roles']));
    const nextActive = patch.is_active ?? target.is_active;
    const nextHasSuper = hasSuperAdmin(nextRoles);

    assertNotSelfDeactivation(auth.user_id, target.id, nextActive);
    // An already-inactive super administrator cannot be the last *active* one, so editing that account is not blocked.
    const targetIsActiveSuper = target.is_active && hasSuperAdmin(targetRoles);
    assertLastSuperAdmin({
      otherActiveSupers: targetIsActiveSuper ? await countOtherActiveSupers(auth.tenant_id, target.id) : 0,
      targetHasSuperAdmin: targetIsActiveSuper,
      nextHasSuperAdmin: nextHasSuper,
      nextActive,
    });

    const nextBranchIds = patch.branch_ids ?? target.user_branches.map((entry) => Number(entry.branch_id));
    assertBranchScope(nextRoles, nextBranchIds);

    const needsScope = patch.branch_ids !== undefined || patch.department_ids !== undefined;
    const [roles, scope] = await Promise.all([
      patch.role_codes === undefined ? Promise.resolve(null) : resolveRoles(auth.tenant_id, patch.role_codes),
      needsScope
        ? resolveScope(
            auth.tenant_id,
            nextBranchIds,
            patch.department_ids ?? target.user_departments.map((entry) => Number(entry.department_id)),
          )
        : Promise.resolve({ branchIds: [] as bigint[], departmentIds: [] as bigint[] }),
    ]);

    const username = patch.username?.trim();
    const email = patch.email?.trim().toLowerCase();
    if (username !== undefined || email !== undefined) {
      await assertUniqueIdentity(auth.tenant_id, username ?? target.username, email ?? target.email ?? '', target.id);
    }

    const changed: string[] = [];
    if (patch.username !== undefined && username !== target.username) changed.push('username');
    if (patch.full_name !== undefined && patch.full_name.trim() !== target.full_name) changed.push('full_name');
    if (patch.email !== undefined && email !== target.email) changed.push('email');
    if (patch.phone !== undefined) changed.push('phone');
    if (patch.position !== undefined) changed.push('position');
    if (patch.employee_id !== undefined) changed.push('employee_id');
    if (patch.user_code !== undefined) changed.push('user_code');
    if (patch.nric !== undefined) changed.push('nric');
    if (patch.role_codes !== undefined) changed.push('roles');
    if (patch.branch_ids !== undefined) changed.push('branches');
    if (patch.department_ids !== undefined) changed.push('departments');
    if (patch.is_active !== undefined && patch.is_active !== target.is_active) changed.push('is_active');

    const scopeChanged =
      patch.role_codes !== undefined ||
      patch.branch_ids !== undefined ||
      patch.department_ids !== undefined ||
      (patch.is_active !== undefined && patch.is_active !== target.is_active);

    await prisma.$transaction(async (tx) => {
      const data: Prisma.UserUpdateInput = {};
      if (username !== undefined) data.username = username;
      if (patch.full_name !== undefined) data.full_name = patch.full_name.trim();
      if (email !== undefined) data.email = email;
      if (patch.phone !== undefined) data.phone = nullableText(patch.phone) ?? null;
      if (patch.position !== undefined) data.position = nullableText(patch.position) ?? null;
      if (patch.employee_id !== undefined) data.employee_id = nullableText(patch.employee_id) ?? null;
      if (patch.user_code !== undefined) data.user_code = nullableText(patch.user_code) ?? null;
      if (patch.is_active !== undefined) data.is_active = patch.is_active;
      if (patch.nric !== undefined) {
        const nric = patch.nric.trim();
        data.nric_enc = nric.length > 0 ? secretBox.seal(nric, `nric:${target.id}`) : null;
      }

      if (Object.keys(data).length > 0) {
        await tx.user.update({ where: { id: target.id }, data });
      }

      if (roles !== null) {
        await tx.userRole.deleteMany({ where: { user_id: target.id } });
        if (roles.length > 0) {
          await tx.userRole.createMany({ data: roles.map((role) => ({ user_id: target.id, role_id: role.id })) });
        }
      }

      if (patch.branch_ids !== undefined) {
        await tx.userBranch.deleteMany({ where: { user_id: target.id } });
        if (scope.branchIds.length > 0) {
          await tx.userBranch.createMany({
            data: scope.branchIds.map((branchId) => ({ user_id: target.id, branch_id: branchId })),
          });
        }
      }

      if (patch.department_ids !== undefined) {
        await tx.userDepartment.deleteMany({ where: { user_id: target.id } });
        if (scope.departmentIds.length > 0) {
          await tx.userDepartment.createMany({
            data: scope.departmentIds.map((departmentId) => ({ user_id: target.id, department_id: departmentId })),
          });
        }
      }

      if (scopeChanged) {
        await tx.refreshToken.updateMany({
          where: { user_id: target.id, revoked_at: null },
          data: { revoked_at: new Date() },
        });
      }
    });

    await writeAudit(auth, context, action, target.id, {
      before: { is_active: target.is_active, roles: targetRoles },
      after: { is_active: nextActive, roles: nextRoles, changed },
    });

    return requireUser(auth.tenant_id, target.id);
  }
}

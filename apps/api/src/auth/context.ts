import type { PrismaClient } from '../generated/prisma/client.js';
import type { PermissionCode, RoleCode } from '@aasb/contracts';

/**
 * The authenticated caller, resolved from the token and the database on every request.
 *
 * Ids are `bigint` — the database's own type — so a query needs no lossy conversion. DTOs convert to numbers at the
 * boundary, where the contract defines ids as JSON numbers.
 *
 * The client never sends any of this. srs/to-be/02 principle 3 and the SEC-09 fix depend on that.
 */
export type AuthContext = {
  user_id: bigint;
  tenant_id: bigint;
  roles: RoleCode[];
  permissions: PermissionCode[];
  /** Branch visibility for branch-scoped roles. Empty means the user is branch-scoped and has no branch. */
  branch_ids: bigint[];
};

/** The shape of the `user_roles` selection: role code plus the role's permission codes. */
type RoleRows = ReadonlyArray<{
  role: { code: string; role_permissions: ReadonlyArray<{ permission: { code: string } }> };
}>;

/**
 * The database is the vocabulary's owner: role and permission codes are seeded from packages/contracts. Shared by the
 * per-request context loader and by sign-in, which needs the same reduction for the session payload.
 */
export function rolesAndPermissions(userRoles: RoleRows): { roles: RoleCode[]; permissions: PermissionCode[] } {
  const roles = userRoles.map((row) => row.role.code as RoleCode);
  const permissions = [
    ...new Set(userRoles.flatMap((row) => row.role.role_permissions.map((rp) => rp.permission.code))),
  ] as PermissionCode[];

  return { roles, permissions };
}

/**
 * Roles and permissions are read from the database, not the token, so revoking a role takes effect on the next request
 * rather than when a 15-minute token expires.
 *
 * Returns null for a missing, inactive or soft-deleted user: a valid token for a disabled account must not work.
 */
export async function loadAuthContext(prisma: PrismaClient, userId: bigint): Promise<AuthContext | null> {
  const user = await prisma.user.findFirst({
    where: { id: userId, is_active: true, deleted_at: null },
    select: {
      id: true,
      tenant_id: true,
      user_branches: { select: { branch_id: true } },
      user_roles: {
        select: {
          role: {
            select: {
              code: true,
              role_permissions: { select: { permission: { select: { code: true } } } },
            },
          },
        },
      },
    },
  });

  if (!user) return null;

  return {
    user_id: user.id,
    tenant_id: user.tenant_id,
    ...rolesAndPermissions(user.user_roles),
    branch_ids: user.user_branches.map((row) => row.branch_id),
  };
}

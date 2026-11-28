import { AppError } from '../http/errors.js';

import type { AuthContext } from '../auth/context.js';
import type { Prisma } from '../generated/prisma/client.js';

/**
 * Who may see a monthly group.
 *
 * - `claim.read.all` sees the tenant, except a branch manager, whose bundle gives the same permission but whose data is
 *   the adjusters in their branches. A branch manager who also holds an HQ role keeps the tenant view.
 * - `claim.read.own` sees only groups where they are the adjuster.
 * - Everyone else is refused. The API checks this on every list, detail and mutation.
 */
const HQ_CLAIM_ROLES = new Set(['manager', 'admin', 'super_admin', 'payroll_clerk', 'payroll_manager']);

export function canReadClaims(auth: AuthContext): boolean {
  return auth.permissions.includes('claim.read.all') || auth.permissions.includes('claim.read.own');
}

export function claimScopeWhere(auth: AuthContext): Prisma.MonthlyClaimGroupWhereInput {
  if (!canReadClaims(auth)) throw AppError.forbidden('You do not have access to monthly claims');

  if (auth.permissions.includes('claim.read.all')) {
    const branchOnly = auth.roles.includes('branchmanager') && !auth.roles.some((role) => HQ_CLAIM_ROLES.has(role));
    if (branchOnly) return { branch_id: { in: auth.branch_ids } };
    return {};
  }

  return { adjuster_id: auth.user_id };
}

/** `true` when the caller is the adjuster who owns the group. */
export function ownsClaimGroup(auth: AuthContext, adjusterId: bigint): boolean {
  return auth.user_id === adjusterId;
}

/** The explicit escape hatch. It still needs a recorded reason and is never a role-name check. */
export function hasClaimOverride(auth: AuthContext): boolean {
  return auth.permissions.includes('claim.admin.override');
}

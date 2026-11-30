import type { AuthContext } from '../auth/context.js';

/**
 * Row scope, resolved from the caller's permissions. It is never read from a query parameter — the V3 defect SEC-09
 * was that omitting `?roles=` returned every casefile (srs/05-rbac-matrix.md, "The caveat that matters").
 *
 * Precedence is deliberate: a manager who also holds `casefile.read.assigned` sees everything, not just their own files.
 */
export type CasefileScope =
  | { kind: 'all' }
  | { kind: 'branch'; branch_ids: bigint[] }
  /** Active assignment only — `read.assigned`. */
  | { kind: 'assigned' }
  /** No casefile permission at all: match nothing, rather than accidentally matching everything. */
  | { kind: 'none' };

export function resolveCasefileScope(auth: AuthContext): CasefileScope {
  if (auth.permissions.includes('casefile.read.all')) return { kind: 'all' };

  if (auth.permissions.includes('casefile.read.branch')) {
    // A branch user with no branch assigned sees nothing. V3 used `branch IN (-999999)` for the same reason.
    return auth.branch_ids.length > 0 ? { kind: 'branch', branch_ids: auth.branch_ids } : { kind: 'none' };
  }

  if (auth.permissions.includes('casefile.read.assigned')) return { kind: 'assigned' };

  return { kind: 'none' };
}

/**
 * The Prisma `where` fragment for a scope. Shape is structurally compatible with `Prisma.CasefileWhereInput`; it is
 * kept dependency-free so it can be unit-tested without a database.
 */
export type CasefileWhere = {
  id?: { in: bigint[] };
  branch_id?: { in: bigint[] };
  assignments?: { some: { user_id: bigint; ended_at: null } };
  fraud_status?: string;
};

/** Assignments are the source of "my files": an adjuster keeps sight of a file after a transfer only if still assigned. */
export function casefileWhere(scope: CasefileScope, userId: bigint): CasefileWhere {
  switch (scope.kind) {
    case 'all':
      return {};
    case 'branch':
      return { branch_id: { in: scope.branch_ids } };
    case 'assigned':
      return { assignments: { some: { user_id: userId, ended_at: null } } };
    case 'none':
      return { id: { in: [] } };
  }
}

import { describe, expect, it } from 'vitest';

import { casefileWhere, resolveCasefileScope } from './casefile-scope.js';

import type { AuthContext } from '../auth/context.js';
import type { PermissionCode } from '@aasb/contracts';

function auth(permissions: PermissionCode[], branchIds: bigint[] = []): AuthContext {
  return {
    user_id: 7n,
    tenant_id: 1n,
    roles: [],
    permissions,
    branch_ids: branchIds,
  };
}

describe('resolveCasefileScope', () => {
  it('gives all-branch scope to a manager', () => {
    expect(resolveCasefileScope(auth(['casefile.read.all']))).toEqual({ kind: 'all' });
  });

  it('gives branch scope with the user branches', () => {
    const scope = resolveCasefileScope(auth(['casefile.read.branch'], [3n, 4n]));
    expect(scope).toEqual({ kind: 'branch', branch_ids: [3n, 4n] });
  });

  it('gives a branch user with no branch the empty scope, not everything', () => {
    expect(resolveCasefileScope(auth(['casefile.read.branch']))).toEqual({ kind: 'none' });
  });

  it('gives assignment scope to an adjuster', () => {
    expect(resolveCasefileScope(auth(['casefile.read.assigned']))).toEqual({ kind: 'assigned' });
  });

  it('gives no scope to a role with no casefile permission', () => {
    expect(resolveCasefileScope(auth(['claim.read.all']))).toEqual({ kind: 'none' });
  });

  it('prefers the widest scope when several are held', () => {
    expect(resolveCasefileScope(auth(['casefile.read.assigned', 'casefile.read.all'], [3n]))).toEqual({
      kind: 'all',
    });
  });
});

describe('casefileWhere', () => {
  it('filters nothing for all-branch scope', () => {
    expect(casefileWhere({ kind: 'all' }, 7n)).toEqual({});
  });

  it('filters by branch ids', () => {
    expect(casefileWhere({ kind: 'branch', branch_ids: [3n, 4n] }, 7n)).toEqual({
      branch_id: { in: [3n, 4n] },
    });
  });

  it('filters by active assignment for an adjuster', () => {
    expect(casefileWhere({ kind: 'assigned' }, 7n)).toEqual({
      assignments: { some: { user_id: 7n, ended_at: null } },
    });
  });

  it('matches nothing for empty scope instead of leaking every row', () => {
    expect(casefileWhere({ kind: 'none' }, 7n)).toEqual({ id: { in: [] } });
  });
});

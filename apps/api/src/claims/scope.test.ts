import { describe, expect, it } from 'vitest';

import { claimScopeWhere } from './scope.js';

import type { AuthContext } from '../auth/context.js';

function auth(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    user_id: 5n,
    tenant_id: 1n,
    roles: ['adjuster'],
    permissions: ['claim.read.own'],
    branch_ids: [],
    ...overrides,
  };
}

describe('claim visibility', () => {
  it('refuses a caller without a claim read permission', () => {
    expect(() => claimScopeWhere(auth({ permissions: ['casefile.read.all'] }))).toThrowError(/monthly claims/);
  });

  it('keeps an adjuster to their own groups', () => {
    expect(claimScopeWhere(auth())).toEqual({ adjuster_id: 5n });
  });

  it('gives an HQ manager the tenant', () => {
    expect(claimScopeWhere(auth({ roles: ['manager'], permissions: ['claim.read.all'] }))).toEqual({});
  });

  it('keeps a branch manager to their branches even though the bundle says read.all', () => {
    expect(
      claimScopeWhere(auth({ roles: ['branchmanager'], permissions: ['claim.read.all'], branch_ids: [3n, 7n] })),
    ).toEqual({ branch_id: { in: [3n, 7n] } });
  });

  it('restores the tenant view when a branch manager also holds an HQ role', () => {
    expect(
      claimScopeWhere(auth({ roles: ['branchmanager', 'manager'], permissions: ['claim.read.all'], branch_ids: [3n] })),
    ).toEqual({});
  });
});

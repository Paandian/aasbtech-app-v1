import { describe, expect, it } from 'vitest';

import {
  assertBranchScope,
  assertLastSuperAdmin,
  assertNotSelfDeactivation,
  assertSuperAdminGrantAllowed,
  assertTargetManageable,
} from './users.js';

describe('admin user rules', () => {
  it('lets a super administrator grant the super administrator role', () => {
    expect(() => assertSuperAdminGrantAllowed(['super_admin'], ['admin', 'super_admin'])).not.toThrow();
  });

  it('refuses an ordinary administrator granting the super administrator role', () => {
    expect(() => assertSuperAdminGrantAllowed(['admin'], ['super_admin'])).toThrow(/Only a super administrator/);
  });

  it('refuses an ordinary administrator managing a super administrator', () => {
    expect(() => assertTargetManageable(['admin'], ['super_admin'])).toThrow(/Only a super administrator/);
    expect(() => assertTargetManageable(['super_admin'], ['super_admin'])).not.toThrow();
  });

  it('requires a branch for branch-scoped roles', () => {
    expect(() => assertBranchScope(['branchclerk'], [])).toThrow(/need at least one branch/);
    expect(() => assertBranchScope(['branchclerk'], [3])).not.toThrow();
    expect(() => assertBranchScope(['adjuster'], [])).not.toThrow();
  });

  it('stops self-deactivation but allows deactivating somebody else', () => {
    expect(() => assertNotSelfDeactivation(7n, 7n, false)).toThrow(/your own account/);
    expect(() => assertNotSelfDeactivation(7n, 8n, false)).not.toThrow();
    expect(() => assertNotSelfDeactivation(7n, 7n, true)).not.toThrow();
  });

  it('protects the last active super administrator', () => {
    expect(() =>
      assertLastSuperAdmin({
        otherActiveSupers: 0,
        targetHasSuperAdmin: true,
        nextHasSuperAdmin: false,
        nextActive: true,
      }),
    ).toThrow(/At least one active super administrator/);

    expect(() =>
      assertLastSuperAdmin({
        otherActiveSupers: 1,
        targetHasSuperAdmin: true,
        nextHasSuperAdmin: false,
        nextActive: true,
      }),
    ).not.toThrow();

    // Deactivating the last one is the same failure.
    expect(() =>
      assertLastSuperAdmin({
        otherActiveSupers: 0,
        targetHasSuperAdmin: true,
        nextHasSuperAdmin: true,
        nextActive: false,
      }),
    ).toThrow(/At least one active super administrator/);

    // A target without the role cannot strand the tenant.
    expect(() =>
      assertLastSuperAdmin({
        otherActiveSupers: 0,
        targetHasSuperAdmin: false,
        nextHasSuperAdmin: false,
        nextActive: false,
      }),
    ).not.toThrow();
  });
});

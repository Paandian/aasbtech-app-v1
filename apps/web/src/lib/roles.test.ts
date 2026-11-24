import { describe, expect, it } from 'vitest';

import { primaryRole, roleLabel, sortRoles } from './roles';

describe('role display', () => {
  it('labels legacy two-word codes', () => {
    expect(roleLabel('super_admin')).toBe('Super Admin');
    expect(roleLabel('branchclerk')).toBe('Branch Clerk');
    expect(roleLabel('payroll_manager')).toBe('Payroll Manager');
    expect(roleLabel('')).toBe('No role');
  });

  it('puts the most significant role first, regardless of database order', () => {
    // The order the API returned for the migrated V3 super-admin.
    const roles = ['manager', 'super_admin', 'payroll_clerk', 'payroll_manager'];

    expect(sortRoles(roles)).toEqual(['super_admin', 'manager', 'payroll_manager', 'payroll_clerk']);
    expect(primaryRole(roles)).toBe('super_admin');
  });

  it('sorts an unknown V3 role after the known ones instead of dropping it', () => {
    const roles = ['auditor', 'manager'];

    expect(sortRoles(roles)).toEqual(['manager', 'auditor']);
    expect(primaryRole(roles)).toBe('manager');
  });

  it('has no primary role for an empty list', () => {
    expect(primaryRole([])).toBeUndefined();
  });
});

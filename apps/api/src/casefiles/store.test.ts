import { describe, expect, it } from 'vitest';

import { assertCanReadCasefiles, buildCasefileWhere, buildOrderBy } from './store.js';

import type { AuthContext } from '../auth/context.js';
import type { PermissionCode, RoleCode } from '@aasb/contracts';
import type { CasefileListQuery } from '@aasb/contracts';

function auth(permissions: PermissionCode[], branchIds: bigint[] = [], roles: RoleCode[] = []): AuthContext {
  return { user_id: 5n, tenant_id: 1n, roles, permissions, branch_ids: branchIds };
}

const base: CasefileListQuery = { page: 1, page_size: 25 };

describe('assertCanReadCasefiles', () => {
  it('allows any casefile read permission', () => {
    expect(() => assertCanReadCasefiles(auth(['casefile.read.branch']))).not.toThrow();
  });

  it('refuses a role with no casefile read permission', () => {
    expect(() => assertCanReadCasefiles(auth(['claim.read.all']))).toThrowError(/access to casefiles/);
  });
});

describe('buildCasefileWhere', () => {
  it('always scopes to the tenant and excludes deleted rows', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), base);
    expect(where.tenant_id).toBe(1n);
    expect(where.deleted_at).toBeNull();
  });

  it('adds no row filter for all-branch scope', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), base);
    expect(where.branch_id).toBeUndefined();
    expect(where.assignments).toBeUndefined();
    expect(where.id).toBeUndefined();
  });

  it('filters a branch user by their branches', () => {
    const where = buildCasefileWhere(auth(['casefile.read.branch'], [3n, 4n]), base);
    expect(where.branch_id).toEqual({ in: [3n, 4n] });
  });

  it('matches nothing for a branch user with no branch', () => {
    const where = buildCasefileWhere(auth(['casefile.read.branch']), base);
    expect(where.id).toEqual({ in: [] });
  });

  it('filters an adjuster by active assignment', () => {
    const where = buildCasefileWhere(auth(['casefile.read.assigned']), base);
    expect(where.assignments).toEqual({ some: { user_id: 5n, ended_at: null } });
  });

  it('turns archived=true into the two archived phases', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), { ...base, archived: true });
    expect(where.phase).toEqual({ in: ['CLOSED', 'CANCELLED'] });
  });

  it('defaults to the seven active phases', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), base);
    expect(where.phase).toEqual({
      in: ['INTAKE', 'INVESTIGATION', 'EDITING', 'APPROVAL', 'FORMATTING', 'INVOICING', 'DISPATCH'],
    });
  });

  it('lets a selected phase win over the archive mode', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), { ...base, archived: false, phase: 'CLOSED' });
    expect(where.phase).toEqual({ in: ['CLOSED'] });
  });

  it('searches text and an exact numeric id', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), { ...base, q: '12345' });
    expect(where.OR).toContainEqual({ id: 12345n });
    expect(where.OR).toContainEqual({ claim_no: { contains: '12345' } });
  });

  it('does not treat a non-numeric search as an id', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), { ...base, q: 'PKR 1234' });
    expect(where.OR?.some((clause) => 'id' in clause)).toBe(false);
  });

  it('applies explicit filters alongside the scope', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), {
      ...base,
      phase: 'INVESTIGATION',
      branch_id: 7,
      insurer_id: 9,
    });
    expect(where.phase).toEqual({ in: ['INVESTIGATION'] });
    expect(where.branch_id).toBe(7n);
    expect(where.insurer_id).toBe(9n);
  });

  it('accepts several phases at once', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), {
      ...base,
      phase: ['INTAKE', 'INVESTIGATION'],
    });
    expect(where.phase).toEqual({ in: ['INTAKE', 'INVESTIGATION'] });
  });
});

describe('buildOrderBy', () => {
  it('defaults to newest updated first', () => {
    expect(buildOrderBy(undefined)).toEqual({ updated_at: 'desc' });
  });

  it('honours a descending field', () => {
    expect(buildOrderBy('-received_at')).toEqual({ received_at: 'desc' });
  });

  it('honours an ascending field', () => {
    expect(buildOrderBy('id')).toEqual({ id: 'asc' });
  });

  it('refuses a field outside the whitelist', () => {
    expect(() => buildOrderBy('password_hash')).toThrowError(/Cannot sort by/);
  });
});

import { describe, expect, it } from 'vitest';

import {
  assertCanReadCasefiles,
  branchPriority,
  buildCasefileWhere,
  buildOrderBy,
  isAwaitingBranchAccept,
  parseSort,
} from './store.js';

import type { AuthContext } from '../auth/context.js';
import type { PermissionCode, RoleCode } from '@aasb/contracts';
import type { CasefileListQuery } from '@aasb/contracts';

function auth(permissions: PermissionCode[], branchIds: bigint[] = [], roles: RoleCode[] = []): AuthContext {
  return { user_id: 5n, tenant_id: 1n, roles, permissions, branch_ids: branchIds };
}

const base: CasefileListQuery = { page: 1, page_size: 25 };

/** `AND` accepts an object or an array; tests read it as an array. */
function andClauses(where: ReturnType<typeof buildCasefileWhere>): Array<Record<string, unknown>> {
  const value = where.AND;
  return (Array.isArray(value) ? value : value ? [value] : []) as Array<Record<string, unknown>>;
}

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

  it('maps a legacy stage to its phase and work state', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), { ...base, stage: 'NEW' });
    expect(where.phase).toBeUndefined();
    expect(where.AND).toEqual([{ OR: [{ phase: 'INTAKE', work_state: 'UNASSIGNED' }] }]);
  });

  it('accepts several stages and keeps search as a separate condition', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), {
      ...base,
      stage: ['NEW', 'BRAC'],
      q: '2019',
    });
    expect(where.AND).toHaveLength(2);
    expect(andClauses(where)[0]).toEqual({
      OR: [
        { phase: 'INTAKE', work_state: 'UNASSIGNED' },
        { phase: 'INTAKE', work_state: 'ASSIGNED' },
      ],
    });
  });

  it('lets closed stages be selected without the archive flag', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), { ...base, stage: 'CLO', archived: false });
    expect(where.AND).toEqual([{ OR: [{ phase: 'CLOSED', work_state: 'DONE' }] }]);
    expect(where.phase).toBeUndefined();
  });

  it('searches text and an exact numeric id', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), { ...base, q: '12345' });
    const search = andClauses(where)[0]?.['OR'];
    expect(search).toContainEqual({ id: 12345n });
    expect(search).toContainEqual({ claim_no: { contains: '12345' } });
  });

  it('does not treat a non-numeric search as an id', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), { ...base, q: 'PKR 1234' });
    const search = (andClauses(where)[0]?.['OR'] ?? []) as Array<Record<string, unknown>>;
    expect(search.some((clause) => 'id' in clause)).toBe(false);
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

  it('applies the detail-search date window to the received or assignment date', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), {
      ...base,
      received_from: '2026-01-01',
      received_to: '2026-01-31',
    });
    const range = { gte: new Date('2026-01-01T00:00:00.000Z'), lte: new Date('2026-01-31T00:00:00.000Z') };
    expect(andClauses(where)).toContainEqual({
      OR: [{ received_at: range }, { received_at: null, insurer_assigned_at: range }],
    });
  });

  it('matches the active adjuster by the users resolved from the free-text term', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), { ...base, adjuster: 'Aminah' }, [5n, 6n]);
    expect(andClauses(where)).toContainEqual({
      assignments: {
        some: { role_type: 'ADJUSTER', ended_at: null, user_id: { in: [5n, 6n] } },
      },
    });
  });

  it('matches nothing when no user carries the adjuster term', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), { ...base, adjuster: 'Nobody' }, []);
    expect(andClauses(where)).toContainEqual({
      assignments: { some: { role_type: 'ADJUSTER', ended_at: null, user_id: { in: [] } } },
    });
  });

  it('matches the exact adjuster id used by Detail-Search', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), { ...base, adjuster_id: 42 });
    expect(andClauses(where)).toContainEqual({
      assignments: { some: { role_type: 'ADJUSTER', ended_at: null, user_id: 42n } },
    });
  });

  it('filters vehicle and the printed reference', () => {
    const where = buildCasefileWhere(auth(['casefile.read.all']), {
      ...base,
      vehicle_no: 'WNM9932',
      reference: 'AA/TPBI/BI/236982/26/KL',
    });
    const clauses = andClauses(where);
    expect(clauses).toContainEqual({ vehicle_no: { contains: 'WNM9932' } });
    expect(clauses).toContainEqual({
      OR: [{ reference_no: { contains: 'AA/TPBI/BI/236982/26/KL' } }, { id: 236982n }],
    });
  });

  it('Detail-Search drops the row scope and the default active phase', () => {
    const where = buildCasefileWhere(auth(['casefile.read.assigned']), { ...base }, [], {
      allScope: true,
      allPhases: true,
    });
    expect(where.tenant_id).toBe(1n);
    expect(where.deleted_at).toBeNull();
    expect(where.phase).toBeUndefined();
    expect(where.assignments).toBeUndefined();
    expect(where.branch_id).toBeUndefined();
    expect(where.id).toBeUndefined();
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

  it('maps the queue labels to columns and relations', () => {
    expect(buildOrderBy('insured')).toEqual({ insured_name: 'asc' });
    expect(buildOrderBy('-vehicle')).toEqual({ vehicle_no: 'desc' });
    expect(buildOrderBy('department')).toEqual({ department: { name: 'asc' } });
    expect(buildOrderBy('-insurer')).toEqual({ insurer: { name: 'desc' } });
    expect(buildOrderBy('branch')).toEqual({ branch: { name: 'asc' } });
    expect(buildOrderBy('-received')).toEqual({ received_at: 'desc' });
    expect(buildOrderBy('updated')).toEqual({ updated_at: 'asc' });
  });

  it('sorts the reference by its numeric id, not the department prefix', () => {
    expect(buildOrderBy('reference')).toEqual([{ id: 'asc' }]);
    expect(buildOrderBy('-reference')).toEqual([{ id: 'desc' }]);
  });

  it('leaves the computed stage, adjuster, TAT and days keys to the store', () => {
    expect(() => buildOrderBy('stage')).toThrowError(/sorted by the casefile store/);
    expect(() => buildOrderBy('adjuster')).toThrowError(/sorted by the casefile store/);
    expect(() => buildOrderBy('tat')).toThrowError(/sorted by the casefile store/);
    expect(() => buildOrderBy('days')).toThrowError(/sorted by the casefile store/);
  });
});

describe('parseSort', () => {
  it('defaults to updated, newest first', () => {
    expect(parseSort(undefined)).toEqual({ field: 'updated', descending: true });
  });

  it('extracts the direction', () => {
    expect(parseSort('-branch')).toEqual({ field: 'branch', descending: true });
    expect(parseSort('reference')).toEqual({ field: 'reference', descending: false });
  });
});

describe('branch acceptance priority', () => {
  it('recognises the branch-acceptance stage', () => {
    expect(isAwaitingBranchAccept({ phase: 'INTAKE', work_state: 'ASSIGNED' })).toBe(true);
    expect(isAwaitingBranchAccept({ phase: 'INTAKE', work_state: 'UNASSIGNED' })).toBe(false);
    expect(isAwaitingBranchAccept({ phase: 'INVESTIGATION', work_state: 'IN_PROGRESS' })).toBe(false);
  });

  it('puts an awaiting file first in either direction', () => {
    const incoming = { phase: 'INTAKE', work_state: 'ASSIGNED' };
    const investigation = { phase: 'INVESTIGATION', work_state: 'IN_PROGRESS' };

    expect(branchPriority(incoming, investigation, true)).toBeLessThan(0);
    expect(branchPriority(investigation, incoming, true)).toBeGreaterThan(0);
    expect(branchPriority(investigation, incoming, false)).toBe(0);
  });
});

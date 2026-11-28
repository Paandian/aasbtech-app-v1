import { describe, expect, it } from 'vitest';

import { availableClaimTransitions, resolveClaimTransition } from './rules.js';

import type { AuthContext } from '../auth/context.js';
import type { ClaimGroupStatus } from '@aasb/contracts';

const GROUP = { status: 'DRAFT' as ClaimGroupStatus, adjuster_id: 5n };

function auth(
  permissions: AuthContext['permissions'],
  user = 5n,
  roles: AuthContext['roles'] = ['adjuster'],
): AuthContext {
  return { user_id: user, tenant_id: 1n, roles, permissions, branch_ids: [] };
}

describe('claim transition rules', () => {
  it('lets the owning adjuster submit a draft', () => {
    const options = availableClaimTransitions(auth(['claim.submit']), GROUP);

    expect(options.map((option) => option.status)).toEqual(['MANAGER_REVIEW']);
    expect(options[0]?.requires_comment).toBe(false);
  });

  it('does not let another adjuster submit someone else’s draft', () => {
    expect(availableClaimTransitions(auth(['claim.submit'], 6n), GROUP)).toEqual([]);
  });

  it('offers the manager the three review decisions and a correction unlock', () => {
    const options = availableClaimTransitions(auth(['claim.review.manager'], 9n, ['manager']), {
      status: 'MANAGER_REVIEW',
      adjuster_id: 5n,
    });

    expect(options.map((option) => [option.status, option.requires_comment])).toEqual([
      ['MANAGER_APPROVED', false],
      ['DRAFT', true],
      ['QUERIED', true],
      ['REJECTED', true],
    ]);
  });

  it('lets the payroll clerk request a correction but not unlock as a manager', () => {
    const clerk = availableClaimTransitions(auth(['claim.review.payroll_clerk'], 9n, ['payroll_clerk']), {
      status: 'PAYROLL_CLERK_REVIEW',
      adjuster_id: 5n,
    });
    expect(clerk.map((option) => [option.status, option.requires_comment])).toEqual([
      ['PAYROLL_CLERK_APPROVED', false],
      ['DRAFT', true],
      ['QUERIED', true],
      ['REJECTED', true],
    ]);

    const manager = availableClaimTransitions(auth(['claim.review.manager'], 9n, ['manager']), {
      status: 'PAYROLL_CLERK_REVIEW',
      adjuster_id: 5n,
    });
    expect(manager).toEqual([]);
  });

  it('requires an amount before marking a group paid', () => {
    const [option] = availableClaimTransitions(auth(['claim.pay'], 9n, ['payroll_manager']), {
      status: 'PAYROLL_MANAGER_REVIEW',
      adjuster_id: 5n,
    });

    expect(option?.status).toBe('PAID');
    expect(option?.requires_amount).toBe(true);
  });

  it('lets the admin override a normal right only with a reason flag', () => {
    const options = availableClaimTransitions(auth(['claim.admin.override'], 1n, ['admin']), GROUP);

    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({ status: 'MANAGER_REVIEW', requires_reason: true });
  });

  it('rejects a transition that is not in the state machine', () => {
    expect(() => resolveClaimTransition(auth(['claim.submit']), GROUP, 'PAID')).toThrowError(
      /Cannot move a claim group from DRAFT to PAID/,
    );
  });

  it('marks a resolved override so the service knows to demand a reason', () => {
    const resolved = resolveClaimTransition(auth(['claim.admin.override'], 1n, ['admin']), GROUP, 'MANAGER_REVIEW');

    expect(resolved.override).toBe(true);
  });
});

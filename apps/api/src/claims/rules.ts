import { AppError } from '../http/errors.js';

import { hasClaimOverride } from './scope.js';

import type { AuthContext } from '../auth/context.js';
import type { ClaimGroupStatus, ClaimTransitionOption, PermissionCode } from '@aasb/contracts';

/**
 * The monthly-claim state machine, in one place. V3 had two controllers that disagreed (CLM-01); this table is the only
 * authority. It is permission-based, not role-name-based, and `claim.admin.override` can force a step only with a
 * recorded reason (SRS 03.11, requirement 6).
 */
export type ClaimRuleGroup = {
  status: ClaimGroupStatus;
  adjuster_id: bigint;
};

export type ClaimTransitionRule = {
  from: ClaimGroupStatus;
  to: ClaimGroupStatus;
  permission: PermissionCode;
  /** The adjuster who owns the group must be the caller. */
  ownerOnly?: boolean;
  requiresComment?: boolean;
  requiresAmount?: boolean;
  label: string;
};

const ACTIONS: ReadonlyArray<ClaimTransitionRule> = [
  // Owner
  {
    from: 'DRAFT',
    to: 'MANAGER_REVIEW',
    permission: 'claim.submit',
    ownerOnly: true,
    label: 'Submit to manager',
  },
  // Manager
  {
    from: 'MANAGER_REVIEW',
    to: 'MANAGER_APPROVED',
    permission: 'claim.review.manager',
    label: 'Approve',
  },
  {
    from: 'MANAGER_REVIEW',
    to: 'DRAFT',
    permission: 'claim.review.manager',
    requiresComment: true,
    label: 'Unlock for correction',
  },
  {
    from: 'MANAGER_REVIEW',
    to: 'QUERIED',
    permission: 'claim.review.manager',
    requiresComment: true,
    label: 'Query',
  },
  {
    from: 'MANAGER_REVIEW',
    to: 'REJECTED',
    permission: 'claim.review.manager',
    requiresComment: true,
    label: 'Reject',
  },
  // Payroll clerk
  {
    from: 'MANAGER_APPROVED',
    to: 'PAYROLL_CLERK_REVIEW',
    permission: 'claim.review.payroll_clerk',
    label: 'Begin payroll review',
  },
  {
    from: 'PAYROLL_CLERK_REVIEW',
    to: 'PAYROLL_CLERK_APPROVED',
    permission: 'claim.review.payroll_clerk',
    label: 'Verify and approve',
  },
  {
    from: 'PAYROLL_CLERK_REVIEW',
    to: 'DRAFT',
    permission: 'claim.review.payroll_clerk',
    requiresComment: true,
    label: 'Request correction',
  },
  {
    from: 'PAYROLL_CLERK_REVIEW',
    to: 'QUERIED',
    permission: 'claim.review.payroll_clerk',
    requiresComment: true,
    label: 'Query',
  },
  {
    from: 'PAYROLL_CLERK_REVIEW',
    to: 'REJECTED',
    permission: 'claim.review.payroll_clerk',
    requiresComment: true,
    label: 'Reject',
  },
  // Payroll manager
  {
    from: 'PAYROLL_CLERK_APPROVED',
    to: 'PAYROLL_MANAGER_REVIEW',
    permission: 'claim.review.payroll_manager',
    label: 'Begin payroll manager review',
  },
  {
    from: 'PAYROLL_MANAGER_REVIEW',
    to: 'PAID',
    permission: 'claim.pay',
    requiresAmount: true,
    label: 'Mark paid',
  },
  {
    from: 'PAYROLL_MANAGER_REVIEW',
    to: 'QUERIED',
    permission: 'claim.review.payroll_manager',
    requiresComment: true,
    label: 'Query',
  },
  {
    from: 'PAYROLL_MANAGER_REVIEW',
    to: 'REJECTED',
    permission: 'claim.review.payroll_manager',
    requiresComment: true,
    label: 'Reject',
  },
  // Query replies
  {
    from: 'QUERIED',
    to: 'MANAGER_REVIEW',
    permission: 'claim.submit',
    ownerOnly: true,
    label: 'Resubmit to manager',
  },
  {
    from: 'QUERIED',
    to: 'PAYROLL_CLERK_APPROVED',
    permission: 'claim.review.payroll_clerk',
    label: 'Close query as payroll approved',
  },
  {
    from: 'QUERIED',
    to: 'PAYROLL_MANAGER_REVIEW',
    permission: 'claim.review.payroll_manager',
    label: 'Send to payroll manager',
  },
  // Carried-forward groups resume in the queue that owned them.
  {
    from: 'PENDING',
    to: 'MANAGER_REVIEW',
    permission: 'claim.review.manager',
    label: 'Resume manager review',
  },
  {
    from: 'PENDING',
    to: 'PAYROLL_CLERK_REVIEW',
    permission: 'claim.review.payroll_clerk',
    label: 'Resume payroll review',
  },
  {
    from: 'PENDING',
    to: 'PAYROLL_MANAGER_REVIEW',
    permission: 'claim.review.payroll_manager',
    label: 'Resume payroll manager review',
  },
];

function toneFor(to: ClaimGroupStatus): ClaimTransitionOption['tone'] {
  switch (to) {
    case 'QUERIED':
      return 'warning';
    case 'REJECTED':
      return 'danger';
    case 'MANAGER_APPROVED':
    case 'PAYROLL_CLERK_APPROVED':
    case 'PAID':
      return 'success';
    default:
      return 'primary';
  }
}

/** The caller's normal permission, ignoring the override. */
function hasNormalRight(auth: AuthContext, group: ClaimRuleGroup, rule: ClaimTransitionRule): boolean {
  if (!auth.permissions.includes(rule.permission)) return false;
  if (rule.ownerOnly === true && group.adjuster_id !== auth.user_id) return false;
  return true;
}

export function findClaimRule(from: ClaimGroupStatus, to: ClaimGroupStatus): ClaimTransitionRule | null {
  return ACTIONS.find((rule) => rule.from === from && rule.to === to) ?? null;
}

export function availableClaimTransitions(auth: AuthContext, group: ClaimRuleGroup): ClaimTransitionOption[] {
  const override = hasClaimOverride(auth);

  return ACTIONS.filter((rule) => rule.from === group.status).flatMap((rule) => {
    const normal = hasNormalRight(auth, group, rule);
    if (!normal && !override) return [];
    return [
      {
        status: rule.to,
        label: rule.label,
        requires_comment: rule.requiresComment === true,
        requires_amount: rule.requiresAmount === true,
        /** An override always carries a reason; a normal move does not. */
        requires_reason: !normal,
        tone: toneFor(rule.to),
      },
    ];
  });
}

export type ResolvedClaimTransition = {
  rule: ClaimTransitionRule;
  /** True when the caller is using `claim.admin.override` rather than their normal right. */
  override: boolean;
};

export function resolveClaimTransition(
  auth: AuthContext,
  group: ClaimRuleGroup,
  target: ClaimGroupStatus,
): ResolvedClaimTransition {
  const rule = findClaimRule(group.status, target);
  if (!rule) {
    throw AppError.invalidTransition(`Cannot move a claim group from ${group.status} to ${target}.`);
  }

  if (hasNormalRight(auth, group, rule)) return { rule, override: false };
  if (hasClaimOverride(auth)) return { rule, override: true };

  throw AppError.forbidden('You cannot perform this claim transition');
}

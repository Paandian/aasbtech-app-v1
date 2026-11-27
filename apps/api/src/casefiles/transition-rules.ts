import type { AuthContext } from '../auth/context.js';
import type { CaseActionCode, TransitionRequest } from '@aasb/contracts';

/**
 * The decision half of a transition: pure, so every rule is unit-testable without a database. The service in
 * `transitions.ts` loads the rows and persists exactly what this returns.
 */

export type TransitionRow = {
  action_code: string;
  from_phase: string;
  from_state: string;
  to_phase: string;
  to_state: string;
  required_permission: string;
  requires_comment: boolean;
  requires_assignee_role: string | null;
};

export type CasefilePosition = {
  id: bigint;
  phase: string;
  work_state: string;
  row_version: number;
  /** Present on the transition service's row; optional so the pure rule tests need not fabricate it. */
  branch_id?: bigint | null;
};

export type LiveAssignment = {
  id: bigint;
  role_type: string;
  user_id: bigint;
};

/** Actions that hand the file to a person, and the assignment role they create. */
export const ASSIGNMENT_ROLE_BY_ACTION: Partial<Record<CaseActionCode, 'ADJUSTER' | 'EDITOR' | 'CLERK'>> = {
  // ASSIGN_BRANCH is deliberately absent: a branch is a destination field, not a person. The BRANCH_ASSIGNED event is
  // its history; BRANCH_ACCEPT is the first person assignment (the adjuster).
  BRANCH_ACCEPT: 'ADJUSTER',
  ASSIGN_EDITOR: 'EDITOR',
  ASSIGN_CLERK: 'CLERK',
};

/** The role whose assignment is accepted or completed by an action. */
export const ACTOR_ROLE_BY_ACTION: Partial<Record<CaseActionCode, 'ADJUSTER' | 'EDITOR' | 'CLERK'>> = {
  ACCEPT_ASSIGNMENT: 'ADJUSTER',
  COMPLETE_INVESTIGATION: 'ADJUSTER',
  ACCEPT_EDITING: 'EDITOR',
  COMPLETE_EDITING: 'EDITOR',
  ACCEPT_FORMATTING: 'CLERK',
  COMPLETE_FORMATTING: 'CLERK',
};

/** The event the audit tab and the monthly-claim trigger read. */
export const EVENT_CODE_BY_ACTION: Record<CaseActionCode, string> = {
  APPLY_DOCUMENT: 'DOCUMENTS_APPLIED',
  ASSIGN_BRANCH: 'BRANCH_ASSIGNED',
  BRANCH_ACCEPT: 'BRANCH_ACCEPTED',
  ACCEPT_ASSIGNMENT: 'ADJUSTER_ACCEPTED',
  COMPLETE_INVESTIGATION: 'INVESTIGATION_COMPLETED',
  ASSIGN_EDITOR: 'EDITOR_ASSIGNED',
  ACCEPT_EDITING: 'EDITING_ACCEPTED',
  COMPLETE_EDITING: 'EDITING_COMPLETED',
  HOLD_APPROVAL: 'APPROVAL_HELD',
  APPROVE_REPORT: 'APPROVED',
  REINVESTIGATE: 'REINVESTIGATED',
  REEDIT: 'REEDITED',
  ASSIGN_CLERK: 'CLERK_ASSIGNED',
  ACCEPT_FORMATTING: 'FORMATTING_ACCEPTED',
  COMPLETE_FORMATTING: 'FORMATTING_COMPLETED',
  INVOICE: 'INVOICED',
  DISPATCH: 'DISPATCHED',
  CONFIRM_DISPATCH: 'DISPATCH_CONFIRMED',
  CLOSE: 'CLOSED',
  CANCEL: 'CANCELLED',
};

export type TransitionError = 'INVALID_TRANSITION' | 'FORBIDDEN' | 'BUSINESS_RULE_VIOLATION' | 'STALE_VERSION';

export type TransitionRefusal = { ok: false; error: TransitionError; message: string };

export type TransitionDecision = {
  ok: true;
  eventCode: string;
  toPhase: string;
  toState: string;
  /** Assignment to create, if this action hands the file to someone. */
  assign: { role: 'BRANCH' | 'ADJUSTER' | 'EDITOR' | 'CLERK'; user_id: bigint; branch_id: bigint | null } | null;
  /** Assignment whose accepted_at or completed_at is stamped. */
  stamp: { assignment_id: bigint; field: 'accepted_at' | 'completed_at' } | null;
  /** Assignments ended by the action. */
  endAll: 'CANCELLED' | 'COMPLETED' | null;
};

export type DecideInput = {
  auth: AuthContext;
  casefile: CasefilePosition;
  request: TransitionRequest;
  /** The matching `workflow_transition` row, or null when the action is not allowed here. */
  transition: TransitionRow | null;
  liveAssignments: LiveAssignment[];
};

/** Acceptance is a branch action: only the branch manager or branch clerk can receive the file. */
export function isBranchAcceptor(auth: AuthContext): boolean {
  return auth.roles.includes('branchmanager') || auth.roles.includes('branchclerk');
}

export function decideTransition(input: DecideInput): TransitionDecision | TransitionRefusal {
  const { auth, casefile, request, transition, liveAssignments } = input;

  if (!transition) {
    return {
      ok: false,
      error: 'INVALID_TRANSITION',
      message: `A file in ${casefile.phase}/${casefile.work_state} cannot ${request.action.toLowerCase().replaceAll('_', ' ')}.`,
    };
  }

  if (!auth.permissions.includes(transition.required_permission as never)) {
    return { ok: false, error: 'FORBIDDEN', message: `Missing permission: ${transition.required_permission}` };
  }

  if (request.action === 'BRANCH_ACCEPT' && !isBranchAcceptor(auth)) {
    return { ok: false, error: 'FORBIDDEN', message: 'Only a branch manager or branch clerk can accept a file.' };
  }

  // Claim capture is part of completing the investigation, not a separate screen. The adjuster role carries both.
  if (request.action === 'COMPLETE_INVESTIGATION' && !auth.permissions.includes('claim.submit')) {
    return { ok: false, error: 'FORBIDDEN', message: 'Missing permission: claim.submit' };
  }

  if (transition.requires_comment && !request.comment?.trim()) {
    return { ok: false, error: 'BUSINESS_RULE_VIOLATION', message: 'A remark is required for this action.' };
  }

  if (transition.requires_assignee_role) {
    const role = transition.requires_assignee_role;
    const held = liveAssignments.some(
      (assignment) => assignment.role_type === role && assignment.user_id === auth.user_id,
    );
    if (!held) {
      return { ok: false, error: 'FORBIDDEN', message: `Only the assigned ${role.toLowerCase()} can do this.` };
    }
  }

  if (request.expected_version !== undefined && request.expected_version !== casefile.row_version) {
    return { ok: false, error: 'STALE_VERSION', message: 'This record changed since you loaded it.' };
  }

  const action = request.action;
  const assignRole = ASSIGNMENT_ROLE_BY_ACTION[action] ?? null;
  const actorRole = ACTOR_ROLE_BY_ACTION[action] ?? null;

  if (action === 'ASSIGN_BRANCH' && !request.branch_id) {
    return { ok: false, error: 'BUSINESS_RULE_VIOLATION', message: 'Choose the branch.' };
  }

  if (assignRole && !request.assignee_user_id) {
    return { ok: false, error: 'BUSINESS_RULE_VIOLATION', message: 'Choose the person to assign this to.' };
  }

  if (action === 'COMPLETE_INVESTIGATION' && !request.claim) {
    return {
      ok: false,
      error: 'BUSINESS_RULE_VIOLATION',
      message: 'Enter the claim amounts before completing the investigation.',
    };
  }

  if (action === 'INVOICE' && !request.invoice) {
    return {
      ok: false,
      error: 'BUSINESS_RULE_VIOLATION',
      message: 'The invoice number and total are required when finalising.',
    };
  }

  const active = actorRole ? liveAssignments.find((a) => a.role_type === actorRole) : undefined;

  return {
    ok: true,
    eventCode: EVENT_CODE_BY_ACTION[action],
    toPhase: transition.to_phase,
    toState: transition.to_state,
    assign:
      assignRole && request.assignee_user_id
        ? {
            role: assignRole,
            user_id: BigInt(request.assignee_user_id),
            branch_id: casefile.branch_id ?? null,
          }
        : null,
    stamp: active
      ? action.startsWith('ACCEPT_')
        ? { assignment_id: active.id, field: 'accepted_at' }
        : action.startsWith('COMPLETE_')
          ? { assignment_id: active.id, field: 'completed_at' }
          : null
      : null,
    endAll:
      action === 'CANCEL' ? 'CANCELLED' : action === 'CLOSE' || action === 'CONFIRM_DISPATCH' ? 'COMPLETED' : null,
  };
}

/** Business date in Kuala Lumpur (`YYYY-MM-DD`), for the DATE columns a transition stamps. */
export function kualaLumpurDate(now: Date): string {
  return new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
}

import { describe, expect, it } from 'vitest';

import { decideTransition, type DecideInput, type TransitionRow } from './transition-rules.js';

import type { AuthContext } from '../auth/context.js';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: [
    'casefile.transition.approve',
    'casefile.assign.editor',
    'casefile.assign.branch',
    'casefile.assign.adjuster',
    'casefile.transition.invoice',
    'casefile.cancel',
    'casefile.transition.edit',
  ],
  branch_ids: [],
};

const approve: TransitionRow = {
  action_code: 'APPROVE_REPORT',
  from_phase: 'APPROVAL',
  from_state: 'ON_HOLD',
  to_phase: 'FORMATTING',
  to_state: 'UNASSIGNED',
  required_permission: 'casefile.transition.approve',
  requires_comment: false,
  requires_assignee_role: null,
};

const casefile = { id: 1n, phase: 'APPROVAL', work_state: 'ON_HOLD', row_version: 3, branch_id: null };

function input(overrides: Partial<DecideInput> = {}): DecideInput {
  return {
    auth,
    casefile,
    request: { action: 'APPROVE_REPORT' },
    transition: approve,
    liveAssignments: [],
    ...overrides,
  };
}

describe('decideTransition', () => {
  it('allows a permitted action and returns the target position and event', () => {
    const decision = decideTransition(input());
    expect(decision.ok).toBe(true);
    if (decision.ok) {
      expect(decision.toPhase).toBe('FORMATTING');
      expect(decision.toState).toBe('UNASSIGNED');
      expect(decision.eventCode).toBe('APPROVED');
    }
  });

  it('refuses an action that is not allowed from the current position', () => {
    const decision = decideTransition(input({ transition: null }));
    expect(decision).toMatchObject({ ok: false, error: 'INVALID_TRANSITION' });
  });

  it('refuses when the caller lacks the permission the row requires', () => {
    const decision = decideTransition(input({ auth: { ...auth, permissions: ['casefile.cancel'] } }));
    expect(decision).toMatchObject({ ok: false, error: 'FORBIDDEN' });
  });

  it('requires a comment when the transition does', () => {
    const reinvestigate: TransitionRow = {
      ...approve,
      action_code: 'REINVESTIGATE',
      requires_comment: true,
      to_phase: 'INTAKE',
      to_state: 'ASSIGNED',
    };
    const decision = decideTransition(input({ transition: reinvestigate, request: { action: 'REINVESTIGATE' } }));
    expect(decision).toMatchObject({ ok: false, error: 'BUSINESS_RULE_VIOLATION' });

    const withComment = decideTransition(
      input({ transition: reinvestigate, request: { action: 'REINVESTIGATE', comment: 'Recheck the police report' } }),
    );
    expect(withComment.ok).toBe(true);
  });

  it('requires the caller to be the active assignee when the transition says so', () => {
    const accept: TransitionRow = {
      ...approve,
      action_code: 'ACCEPT_EDITING',
      from_phase: 'EDITING',
      from_state: 'ASSIGNED',
      to_phase: 'EDITING',
      to_state: 'IN_PROGRESS',
      required_permission: 'casefile.transition.edit',
      requires_assignee_role: 'EDITOR',
    };
    const position = { ...casefile, phase: 'EDITING', work_state: 'ASSIGNED' };

    expect(
      decideTransition(input({ transition: accept, casefile: position, request: { action: 'ACCEPT_EDITING' } })),
    ).toMatchObject({ ok: false, error: 'FORBIDDEN' });

    const held = decideTransition(
      input({
        transition: accept,
        casefile: position,
        request: { action: 'ACCEPT_EDITING' },
        liveAssignments: [{ id: 77n, role_type: 'EDITOR', user_id: 5n }],
      }),
    );
    expect(held.ok).toBe(true);
    if (held.ok) expect(held.stamp).toEqual({ assignment_id: 77n, field: 'accepted_at' });
  });

  it('refuses a stale version', () => {
    const decision = decideTransition(input({ request: { action: 'APPROVE_REPORT', expected_version: 2 } }));
    expect(decision).toMatchObject({ ok: false, error: 'STALE_VERSION' });
  });

  it('requires an assignee for the actions that hand the file on', () => {
    const assignEditor: TransitionRow = {
      ...approve,
      action_code: 'ASSIGN_EDITOR',
      from_phase: 'EDITING',
      from_state: 'UNASSIGNED',
      to_phase: 'EDITING',
      to_state: 'ASSIGNED',
      required_permission: 'casefile.assign.editor',
    };
    const position = { ...casefile, phase: 'EDITING', work_state: 'UNASSIGNED' };

    expect(
      decideTransition(input({ transition: assignEditor, casefile: position, request: { action: 'ASSIGN_EDITOR' } })),
    ).toMatchObject({ ok: false, error: 'BUSINESS_RULE_VIOLATION' });

    const assigned = decideTransition(
      input({
        transition: assignEditor,
        casefile: position,
        request: { action: 'ASSIGN_EDITOR', assignee_user_id: 88 },
      }),
    );
    expect(assigned.ok).toBe(true);
    if (assigned.ok) expect(assigned.assign).toEqual({ role: 'EDITOR', user_id: 88n, branch_id: null });
  });

  it('requires the eight claim amounts and claim.submit when completing the investigation', () => {
    const complete: TransitionRow = {
      ...approve,
      action_code: 'COMPLETE_INVESTIGATION',
      from_phase: 'INVESTIGATION',
      from_state: 'IN_PROGRESS',
      to_phase: 'EDITING',
      to_state: 'UNASSIGNED',
      required_permission: 'casefile.transition.investigate',
      requires_assignee_role: 'ADJUSTER',
    };
    const position = { ...casefile, phase: 'INVESTIGATION', work_state: 'IN_PROGRESS' };
    const adjusterAuth: AuthContext = {
      ...auth,
      roles: ['adjuster'],
      permissions: ['casefile.transition.investigate', 'claim.submit'],
    };
    const held = [{ id: 9n, role_type: 'ADJUSTER', user_id: 5n }];
    const claim = {
      mileage: '10.00',
      additional: '0.00',
      sd_stamps: '0.00',
      medical_report: '0.00',
      police_doc: '0.00',
      jpj_doc: '0.00',
      misc: '0.00',
      typing: '0.00',
    };

    expect(
      decideTransition(
        input({
          auth: adjusterAuth,
          transition: complete,
          casefile: position,
          request: { action: 'COMPLETE_INVESTIGATION' },
          liveAssignments: held,
        }),
      ),
    ).toMatchObject({ ok: false, error: 'BUSINESS_RULE_VIOLATION' });

    expect(
      decideTransition(
        input({
          auth: { ...adjusterAuth, permissions: ['casefile.transition.investigate'] },
          transition: complete,
          casefile: position,
          request: { action: 'COMPLETE_INVESTIGATION', claim },
          liveAssignments: held,
        }),
      ),
    ).toMatchObject({ ok: false, error: 'FORBIDDEN' });

    const accepted = decideTransition(
      input({
        auth: adjusterAuth,
        transition: complete,
        casefile: position,
        request: { action: 'COMPLETE_INVESTIGATION', claim },
        liveAssignments: held,
      }),
    );
    expect(accepted.ok).toBe(true);
    if (accepted.ok) expect(accepted.eventCode).toBe('INVESTIGATION_COMPLETED');
  });

  it('requires the invoice values when finalising', () => {
    const invoice: TransitionRow = {
      ...approve,
      action_code: 'INVOICE',
      from_phase: 'INVOICING',
      from_state: 'IN_PROGRESS',
      to_phase: 'DISPATCH',
      to_state: 'READY',
      required_permission: 'casefile.transition.invoice',
    };
    const position = { ...casefile, phase: 'INVOICING', work_state: 'IN_PROGRESS' };

    expect(
      decideTransition(input({ transition: invoice, casefile: position, request: { action: 'INVOICE' } })),
    ).toMatchObject({ ok: false, error: 'BUSINESS_RULE_VIOLATION' });

    expect(
      decideTransition(
        input({
          transition: invoice,
          casefile: position,
          request: { action: 'INVOICE', invoice: { invoice_no: 'INV-1', invoice_total: '100.00' } },
        }),
      ).ok,
    ).toBe(true);
  });

  it('assigns a branch as a destination, not a person', () => {
    const assignBranch: TransitionRow = {
      ...approve,
      action_code: 'ASSIGN_BRANCH',
      from_phase: 'INTAKE',
      from_state: 'UNASSIGNED',
      to_phase: 'INTAKE',
      to_state: 'ASSIGNED',
      required_permission: 'casefile.assign.branch',
    };
    const intake = { ...casefile, phase: 'INTAKE', work_state: 'UNASSIGNED', branch_id: 6n };

    const decision = decideTransition(
      input({
        transition: assignBranch,
        casefile: intake,
        request: { action: 'ASSIGN_BRANCH', branch_id: 6 },
      }),
    );

    expect(decision.ok).toBe(true);
    if (decision.ok) {
      expect(decision.assign).toBeNull();
      expect(decision.toState).toBe('ASSIGNED');
    }
  });

  it('refuses a branch assignment without a branch', () => {
    const assignBranch: TransitionRow = {
      ...approve,
      action_code: 'ASSIGN_BRANCH',
      from_phase: 'INTAKE',
      from_state: 'UNASSIGNED',
      to_phase: 'INTAKE',
      to_state: 'ASSIGNED',
      required_permission: 'casefile.assign.branch',
    };
    const intake = { ...casefile, phase: 'INTAKE', work_state: 'UNASSIGNED', branch_id: null };
    const decision = decideTransition(
      input({ transition: assignBranch, casefile: intake, request: { action: 'ASSIGN_BRANCH' } }),
    );
    expect(decision.ok).toBe(false);
  });

  it('only a branch manager or branch clerk can accept a branch', () => {
    const accept: TransitionRow = {
      ...approve,
      action_code: 'BRANCH_ACCEPT',
      from_phase: 'INTAKE',
      from_state: 'ASSIGNED',
      to_phase: 'INVESTIGATION',
      to_state: 'ASSIGNED',
      required_permission: 'casefile.assign.adjuster',
    };
    const assigned = { ...casefile, phase: 'INTAKE', work_state: 'ASSIGNED', branch_id: 6n };
    const manager = decideTransition(
      input({ transition: accept, casefile: assigned, request: { action: 'BRANCH_ACCEPT', assignee_user_id: 9 } }),
    );
    expect(manager.ok).toBe(false);

    const branchManager = decideTransition(
      input({
        auth: { ...auth, roles: ['branchmanager'], branch_ids: [6n] },
        transition: accept,
        casefile: assigned,
        request: { action: 'BRANCH_ACCEPT', assignee_user_id: 9 },
      }),
    );
    expect(branchManager.ok).toBe(true);
  });

  it('marks the file for closing all assignments on cancel and close', () => {
    const cancel: TransitionRow = {
      ...approve,
      action_code: 'CANCEL',
      from_phase: 'APPROVAL',
      from_state: 'ON_HOLD',
      to_phase: 'CANCELLED',
      to_state: 'DONE',
      required_permission: 'casefile.cancel',
      requires_comment: true,
    };
    const decision = decideTransition(
      input({ transition: cancel, request: { action: 'CANCEL', comment: 'Insurer withdrew the file' } }),
    );
    expect(decision.ok).toBe(true);
    if (decision.ok) expect(decision.endAll).toBe('CANCELLED');
  });
});

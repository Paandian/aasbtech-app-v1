import type { CaseActionCode } from '@aasb/contracts';

export type WorkflowActionTone = 'blue' | 'green' | 'amber' | 'violet' | 'teal' | 'rose' | 'slate';

export type WorkflowActionIcon =
  | 'document'
  | 'branch'
  | 'check'
  | 'check-circle'
  | 'user'
  | 'user-check'
  | 'clipboard-check'
  | 'edit'
  | 'pause'
  | 'rotate'
  | 'receipt'
  | 'send'
  | 'lock'
  | 'cancel';

/**
 * The workflow actions are the primary verbs on the detail screen. Each action gets its own tone and icon so a row of
 * buttons reads as a set of distinct next steps rather than a wall of identical keys.
 */
const ACTION_META: Record<CaseActionCode, { tone: WorkflowActionTone; icon: WorkflowActionIcon }> = {
  APPLY_DOCUMENT: { tone: 'blue', icon: 'document' },
  ASSIGN_BRANCH: { tone: 'violet', icon: 'branch' },
  BRANCH_ACCEPT: { tone: 'teal', icon: 'branch' },
  ACCEPT_ASSIGNMENT: { tone: 'green', icon: 'user-check' },
  COMPLETE_INVESTIGATION: { tone: 'amber', icon: 'clipboard-check' },
  ASSIGN_EDITOR: { tone: 'violet', icon: 'user' },
  ACCEPT_EDITING: { tone: 'green', icon: 'check' },
  COMPLETE_EDITING: { tone: 'amber', icon: 'edit' },
  HOLD_APPROVAL: { tone: 'slate', icon: 'pause' },
  APPROVE_REPORT: { tone: 'green', icon: 'check-circle' },
  REINVESTIGATE: { tone: 'rose', icon: 'rotate' },
  REEDIT: { tone: 'amber', icon: 'edit' },
  ASSIGN_CLERK: { tone: 'teal', icon: 'user' },
  ACCEPT_FORMATTING: { tone: 'green', icon: 'check' },
  COMPLETE_FORMATTING: { tone: 'amber', icon: 'clipboard-check' },
  INVOICE: { tone: 'teal', icon: 'receipt' },
  DISPATCH: { tone: 'blue', icon: 'send' },
  CONFIRM_DISPATCH: { tone: 'green', icon: 'check-circle' },
  CLOSE: { tone: 'slate', icon: 'lock' },
  CANCEL: { tone: 'rose', icon: 'cancel' },
};

/** Button text for the 20 actions. Kept apart from stage labels: these are verbs. */
const ACTION_LABELS: Record<CaseActionCode, string> = {
  APPLY_DOCUMENT: 'Apply documents',
  ASSIGN_BRANCH: 'Assign branch',
  BRANCH_ACCEPT: 'Accept branch',
  ACCEPT_ASSIGNMENT: 'Accept assignment',
  COMPLETE_INVESTIGATION: 'Complete investigation',
  ASSIGN_EDITOR: 'Assign editor',
  ACCEPT_EDITING: 'Accept editing',
  COMPLETE_EDITING: 'Complete editing',
  HOLD_APPROVAL: 'Hold approval',
  APPROVE_REPORT: 'Approve report',
  REINVESTIGATE: 'Re-investigate',
  REEDIT: 'Re-edit',
  ASSIGN_CLERK: 'Assign clerk',
  ACCEPT_FORMATTING: 'Accept formatting',
  COMPLETE_FORMATTING: 'Complete formatting',
  INVOICE: 'Invoice',
  DISPATCH: 'Dispatch',
  CONFIRM_DISPATCH: 'Confirm dispatch',
  CLOSE: 'Close',
  CANCEL: 'Cancel',
};

export function actionLabel(action: CaseActionCode | string): string {
  return ACTION_LABELS[action as CaseActionCode] ?? action;
}

export function actionTone(action: CaseActionCode | string): WorkflowActionTone {
  return ACTION_META[action as CaseActionCode]?.tone ?? 'slate';
}

export function actionIcon(action: CaseActionCode | string): WorkflowActionIcon {
  return ACTION_META[action as CaseActionCode]?.icon ?? 'check';
}

import type { CaseActionCode } from '@aasb/contracts';

/** Button text for the 20 actions. Kept apart from stage labels: these are verbs. */
const ACTION_LABELS: Record<CaseActionCode, string> = {
  APPLY_DOCUMENT: 'Documents applied',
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
  CLOSE: 'Close file',
  CANCEL: 'Cancel file',
};

export function actionLabel(action: CaseActionCode | string): string {
  return ACTION_LABELS[action as CaseActionCode] ?? action;
}

import type { CasefileActivity } from '@aasb/contracts';

const LABELS: Record<string, string> = {
  REGISTERED: 'File registered',
  DOCUMENTS_APPLIED: 'Documents applied',
  BRANCH_ASSIGNED: 'Branch assigned',
  BRANCH_ACCEPTED: 'Branch accepted',
  ADJUSTER_ACCEPTED: 'Adjuster accepted',
  INVESTIGATION_COMPLETED: 'Investigation completed',
  EDITOR_ASSIGNED: 'Editor assigned',
  EDITING_ACCEPTED: 'Editing accepted',
  EDITING_COMPLETED: 'Editing completed',
  APPROVAL_HELD: 'Approval held',
  APPROVED: 'Report approved',
  REINVESTIGATED: 'Re-investigation requested',
  REEDITED: 'Re-edit requested',
  CLERK_ASSIGNED: 'Formatting clerk assigned',
  ADJUSTER_TRANSFERRED: 'Adjuster transferred',
  CLERK_TRANSFERRED: 'Formatting clerk transferred',
  FORMATTING_ASSIGNED: 'Formatting clerk assigned',
  FORMATTING_ACCEPTED: 'Formatting accepted',
  FORMATTING_COMPLETED: 'Formatting completed',
  INVOICED: 'Invoice captured',
  DISPATCHED: 'Dispatched',
  DISPATCH_CONFIRMED: 'Dispatch confirmed',
  CLOSED: 'File closed',
  CANCELLED: 'File cancelled',
  CASE_EDITED: 'Casefile edited',
  CASEFILE_FRAUD_STATUS_CHANGED: 'Case status changed',
  NRIC_REVEALED: 'NRIC revealed',
  DOCUMENT_UPLOADED: 'Document uploaded',
  DOCUMENT_DELETED: 'Document deleted',
  COMMENT_ADDED: 'Comment added',
  COMMENT_DELETED: 'Comment deleted',
};

/** Unknown codes still read as a sentence rather than a raw enum from the database. */
export function activityLabel(code: string): string {
  const known = LABELS[code];
  if (known) return known;
  const words = code.replaceAll('_', ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A short, human detail from the event payload; labels already carry the action. */
export function activityDetail(event: CasefileActivity): string | null {
  const payload = event.payload as { fields?: unknown; field?: unknown } | null;

  if (event.event_code === 'CASE_EDITED' && payload && Array.isArray(payload.fields)) {
    const fields = payload.fields.filter((field): field is string => typeof field === 'string');
    return fields.length > 0 ? `Changed: ${fields.join(', ')}` : null;
  }

  if (event.event_code === 'NRIC_REVEALED' && payload && typeof payload.field === 'string') {
    const fields: Record<string, string> = { insured: 'Insured', driver: 'Driver', third_party: 'Third party' };
    return fields[payload.field] ?? payload.field;
  }

  if (event.event_code === 'CASEFILE_FRAUD_STATUS_CHANGED' && payload) {
    const from = typeof (payload as { from?: unknown }).from === 'string' ? (payload as { from: string }).from : null;
    const to = typeof (payload as { to?: unknown }).to === 'string' ? (payload as { to: string }).to : null;
    const remark =
      typeof (payload as { remark?: unknown }).remark === 'string' ? (payload as { remark: string }).remark : null;
    const labels: Record<string, string> = {
      GENUINE: 'Genuine',
      SUSPECTED_FRAUD: 'Suspected Fraud',
      FRAUD: 'Fraud',
    };
    const change = [from, to]
      .filter((value): value is string => value !== null)
      .map((value) => labels[value] ?? value)
      .join(' → ');
    return remark ? `${change} — ${remark}` : change || null;
  }

  return null;
}

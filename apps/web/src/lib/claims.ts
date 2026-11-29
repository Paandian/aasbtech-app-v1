import type { ClaimGroupStatus } from '@aasb/contracts';

const STATUS_LABELS: Record<ClaimGroupStatus, string> = {
  'PRE-DRAFT': 'Pre-draft',
  DRAFT: 'Draft',
  MANAGER_REVIEW: 'Manager review',
  MANAGER_APPROVED: 'Manager approved',
  QUERIED: 'Queried',
  REJECTED: 'Rejected',
  PAYROLL_CLERK_REVIEW: 'Payroll clerk review',
  PAYROLL_CLERK_APPROVED: 'Payroll clerk approved',
  PAYROLL_MANAGER_REVIEW: 'Payroll manager review',
  PAID: 'Paid',
  PENDING: 'Pending',
  TRANSFERRED: 'Transferred',
};

export function claimStatusLabel(status: ClaimGroupStatus): string {
  return STATUS_LABELS[status];
}

/** Where the group sits in the chain: draft, review, approved, paid, or needing attention. */
export type ClaimStatusTone = 'draft' | 'review' | 'approved' | 'attention' | 'paid' | 'pending';

export function claimStatusTone(status: ClaimGroupStatus): ClaimStatusTone {
  switch (status) {
    case 'DRAFT':
    case 'PRE-DRAFT':
      return 'draft';
    case 'MANAGER_REVIEW':
    case 'PAYROLL_CLERK_REVIEW':
    case 'PAYROLL_MANAGER_REVIEW':
      return 'review';
    case 'MANAGER_APPROVED':
    case 'PAYROLL_CLERK_APPROVED':
      return 'approved';
    case 'QUERIED':
    case 'REJECTED':
      return 'attention';
    case 'PAID':
      return 'paid';
    case 'PENDING':
    case 'TRANSFERRED':
      return 'pending';
  }
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** `2026-11` → `November 2026`, without constructing a Date (which would shift the month in some time zones). */
export function claimMonthLabel(month: string): string {
  const [year, index] = month.split('-');
  const name = MONTHS[Number(index) - 1];
  return name && year ? `${name} ${year}` : month;
}

/** The current business month in Kuala Lumpur. */
export function currentClaimMonth(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  return `${year}-${month}`;
}

/** The claim activity feed: one sentence for the event, and a short detail when there is one. */
export function claimEventLabel(code: string): string {
  switch (code) {
    case 'CLAIM_GROUP_CREATED':
      return 'Claim group created';
    case 'CLAIM_STATUS_CHANGED':
      return 'Status changed';
    case 'CLAIM_ACTIVATED':
      return 'Claim activated';
    case 'CLAIM_UNLOCKED':
      return 'Unlocked for correction';
    case 'CLAIM_RESUBMITTED':
      return 'Correction resubmitted';
    case 'CLAIM_CORRECTION_EXPIRED':
      return 'Correction window expired';
    case 'FORECAST_CREATED':
      return 'Current-month forecast created';
    case 'FORECAST_REPAIRED':
      return 'Current-month forecast repaired';
    case 'CLAIM_SECTION_B_UPDATED':
      return 'Section B updated';
    case 'CLAIM_SECTION_C_UPDATED':
      return 'Section C updated';
    case 'CLAIM_MESSAGE_SENT':
      return 'Correction message sent';
    case 'CLAIM_HOLD_SET':
      return 'Claim placed on hold';
    case 'CLAIM_HOLD_RELEASED':
      return 'Claim hold released';
    case 'CLAIM_LINES_MOVED':
      return 'Lines moved to the active claim';
    case 'CLAIM_LINES_RECEIVED':
      return 'Lines received from a PENDING claim';
    case 'CLAIM_ATTACHMENT_UPLOADED':
      return 'Document uploaded';
    case 'CLAIM_ATTACHMENT_DELETED':
      return 'Document removed';
    case 'CLAIM_TRANSFERRED':
      return 'PENDING claim transferred';
    case 'CLAIM_NOTE_ADDED':
      return 'Note added';
    case 'CLAIM_RECEIPT_RECORDED':
      return 'Receipt recorded';
    case 'CLAIM_RECEIPT_CANCELLED':
      return 'Receipt cancelled';
    default:
      return code
        .replaceAll('_', ' ')
        .toLowerCase()
        .replace(/^./, (letter) => letter.toUpperCase());
  }
}

export function claimEventDetail(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = payload as {
    from?: unknown;
    to?: unknown;
    comment?: unknown;
    reason?: unknown;
    rows?: unknown;
    count?: unknown;
    remaining?: unknown;
  };

  if (typeof value.from === 'string' && typeof value.to === 'string') {
    const detail = `${claimStatusLabel(value.from as ClaimGroupStatus)} → ${claimStatusLabel(value.to as ClaimGroupStatus)}`;
    const note =
      typeof value.comment === 'string' ? value.comment : typeof value.reason === 'string' ? value.reason : null;
    return note ? `${detail} · ${note}` : detail;
  }

  if (typeof value.rows === 'number') return `${String(value.rows)} row${value.rows === 1 ? '' : 's'}`;
  if (typeof value.count === 'number') {
    const lines = `${String(value.count)} line${value.count === 1 ? '' : 's'}`;
    return typeof value.remaining === 'number' ? `${lines} · ${String(value.remaining)} remaining` : lines;
  }
  return null;
}

/** Sums claim line amounts as a two-decimal string. The travel advance is already stored negative. */
export function sumClaimAmounts(lines: readonly { amount: string }[]): string {
  return lines.reduce((sum, line) => sum + Number(line.amount), 0).toFixed(2);
}

/** The sample orders Section A/B by invoice number; blank invoice numbers go last. */
export function sortClaimLinesByInvoice<T extends { invoice_no: string | null }>(lines: readonly T[]): T[] {
  return [...lines].sort((left, right) => {
    const a = left.invoice_no?.trim() ?? '';
    const b = right.invoice_no?.trim() ?? '';
    if (a === '' && b !== '') return 1;
    if (b === '' && a !== '') return -1;
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  });
}

/** The V3 TYPE column: the stored type, otherwise the department/classification from the casefile reference. */
export function claimLineType(line: {
  claim_type: string | null;
  casefile_reference: string | null;
  label: string | null;
}): string {
  if (line.claim_type) return line.claim_type;
  const parts = (line.casefile_reference ?? '').split('/').filter(Boolean);
  if (parts.length >= 3) return `${parts[1] ?? ''}/${parts[2] ?? ''}`;
  return line.label ?? '—';
}

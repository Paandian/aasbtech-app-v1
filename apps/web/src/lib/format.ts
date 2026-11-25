/**
 * Display formatting. Business dates (`YYYY-MM-DD`) are formatted by string, never through `Date`, so a stored date
 * cannot shift a day when the browser is in another time zone. Timestamps are real instants and render in Kuala Lumpur.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The 18 legacy stage labels, unchanged so screens read like V3. */
const STAGE_LABELS: Record<string, string> = {
  NEW: 'New',
  PEND: 'Pending Documents',
  BRAC: 'Branch Acceptance',
  ADAC: 'Adjuster Acceptance',
  INVE: 'Under Investigation',
  PEDI: 'Pending Editing',
  EDAC: 'Editor Acceptance',
  EDI: 'Editing',
  PAPP: 'Pending Approval',
  HOLD: 'Approval On Hold',
  PFORM: 'Pending Formatting',
  CLERK: 'Clerk Acceptance',
  FOIN: 'Formatting and Invoicing',
  INFI: 'Invoicing and Finalisation',
  DISP: 'Dispatch',
  PDISP: 'Pending Dispatch',
  CLO: 'Closed',
  CANC: 'Cancelled',
};

export function stageLabel(code: string | null): string {
  if (!code) return '—';
  return STAGE_LABELS[code] ?? code;
}

export type StageTone = 'open' | 'hold' | 'done' | 'cancel';

export function stageTone(code: string | null): StageTone {
  if (code === 'CLO') return 'done';
  if (code === 'CANC') return 'cancel';
  if (code === 'HOLD') return 'hold';
  return 'open';
}

export function formatBusinessDate(value: string | null): string {
  if (!value) return '—';
  const [year, month, day] = value.split('-');
  if (!year || !month || !day) return value;
  return `${String(Number(day))} ${MONTHS[Number(month) - 1] ?? month} ${year}`;
}

export function formatTimestamp(value: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-MY', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kuala_Lumpur',
  }).format(new Date(value));
}

/** Money arrives as a decimal string; format it without ever turning it into a float first. */
export function formatMoney(value: string | null): string {
  if (value === null) return '—';
  const amount = Number(value);
  if (!Number.isFinite(amount)) return value;
  return `RM ${amount.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatQuantity(value: number): string {
  return value.toLocaleString('en-MY');
}

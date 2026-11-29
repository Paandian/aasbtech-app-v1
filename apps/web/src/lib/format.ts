/**
 * Display formatting. Business dates (`YYYY-MM-DD`) are formatted by string, never through `Date`, so a stored date
 * cannot shift a day when the browser is in another time zone. Timestamps are real instants and render in Kuala Lumpur.
 */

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

/**
 * Short labels for the list column, where the full V3 label ("Invoicing and Finalisation") does not fit. The detail
 * screen and printed artefacts keep the full label.
 */
const STAGE_SHORT_LABELS: Record<string, string> = {
  NEW: 'New',
  PEND: 'Pending Docs',
  BRAC: 'Branch Accept',
  ADAC: 'Adjuster Accept',
  INVE: 'Investigation',
  PEDI: 'Pending Edit',
  EDAC: 'Editor Accept',
  EDI: 'Editing',
  PAPP: 'Pending Approval',
  HOLD: 'On Hold',
  PFORM: 'Pending Format',
  CLERK: 'Clerk Accept',
  FOIN: 'Formatting',
  INFI: 'Invoicing',
  DISP: 'Dispatch',
  PDISP: 'Pending Dispatch',
  CLO: 'Closed',
  CANC: 'Cancelled',
};

export function stageShortLabel(code: string | null): string {
  if (!code) return '—';
  return STAGE_SHORT_LABELS[code] ?? code;
}

export type StageTone = 'open' | 'hold' | 'done' | 'cancel';

export function stageTone(code: string | null): StageTone {
  if (code === 'CLO') return 'done';
  if (code === 'CANC') return 'cancel';
  if (code === 'HOLD') return 'hold';
  return 'open';
}

/** Business dates render as `DD/MM/YYYY`, the format the client uses. Never through `Date`, so no day shift. */
export function formatBusinessDate(value: string | null): string {
  if (!value) return '—';
  const [year, month, day] = value.split('-');
  if (!year || !month || !day) return value;
  return `${day}/${month}/${year}`;
}

/** Timestamps render as `DD/MM/YYYY HH:mm` in Kuala Lumpur (UTC+8, no daylight saving). */
export function formatTimestamp(value: string | null): string {
  if (!value) return '—';

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value));

  const part = (type: string): string => parts.find((item) => item.type === type)?.value ?? '';

  return `${part('day')}/${part('month')}/${part('year')} ${part('hour')}:${part('minute')}`;
}

/** Money arrives as a decimal string; format it without ever turning it into a float first. */
export function formatMoney(value: string | null): string {
  if (value === null) return '—';
  const amount = Number(value);
  if (!Number.isFinite(amount)) return value;
  return `RM ${amount.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Grouped amount without the currency prefix, for tables whose column heading already carries it. */
export function formatAmount(value: string | null): string {
  if (value === null) return '—';
  const amount = Number(value);
  if (!Number.isFinite(amount)) return value;
  return amount.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Dialog input → the strict two-decimal money string the API expects. Plain `1500` becomes `1500.00`. */
export function normalizeMoneyInput(value: string): string | null {
  const trimmed = value.trim();
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(trimmed)) return null;
  return Number(trimmed).toFixed(2);
}

export function formatQuantity(value: number): string {
  return value.toLocaleString('en-MY');
}

/**
 * Migrated assignment times come from a V3 date column, so they land at midnight. Show those as a plain date instead of
 * "00:00"; a real time still shows in full.
 */
export function formatMoment(value: string | null): string {
  const formatted = formatTimestamp(value);
  return formatted.endsWith(' 00:00') ? formatted.slice(0, 10) : formatted;
}

/** Bytes for a document row; binary units, one decimal, no false precision. */
export function formatBytes(value: number | null): string {
  if (value === null) return '—';
  if (value < 1024) return `${String(value)} B`;

  const units = ['KB', 'MB', 'GB'];
  let size = value / 1024;
  let index = 0;

  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }

  return `${size.toFixed(size >= 10 ? 0 : 1)} ${units[index] ?? 'KB'}`;
}

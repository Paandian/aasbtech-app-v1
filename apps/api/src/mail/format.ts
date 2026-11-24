/** Enough to tell "which address" apart in a log without writing the address itself. */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  return `${local.slice(0, 1)}***@${domain}`;
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

/** `CASE_ASSIGNED` → `Case Assigned`. Used only when a template has no human name of its own. */
export function humanizeCode(code: string): string {
  const words = code
    .toLowerCase()
    .split('_')
    .filter((word) => word.length > 0)
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`);

  return words.length > 0 ? words.join(' ') : 'Notification';
}

/** `casefile_id` → `Casefile id`, for payload labels where title case reads like a heading. */
export function humanizeKey(key: string): string {
  const parts = key
    .toLowerCase()
    .split('_')
    .filter((part) => part.length > 0);
  if (parts.length === 0) return key;

  const first = parts[0] ?? key;
  return [`${first.charAt(0).toUpperCase()}${first.slice(1)}`, ...parts.slice(1)].join(' ');
}

/** Payload keys are producer-defined; render them as readable `Key: value` lines instead of guessing fields. */
export function formatPayload(payload: unknown): string[] {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return [];

  return Object.entries(payload as Record<string, unknown>).map(([key, value]) => {
    const rendered = typeof value === 'string' ? value : (JSON.stringify(value) ?? String(value));
    return `${humanizeKey(key)}: ${rendered}`;
  });
}

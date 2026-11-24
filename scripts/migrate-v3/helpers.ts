export type SourceUser = { id: number | bigint; username: string | null };

/**
 * Trims, fills blanks, and suffixes collisions deterministically by id. MySQL compares usernames case-insensitively.
 * `collision` is true only when another user already held the name; a trailing space is trimmed silently.
 */
export function uniqueUsernames(
  rows: readonly SourceUser[],
): Map<bigint, { username: string; changed: boolean; collision: boolean }> {
  const used = new Set<string>();
  const result = new Map<bigint, { username: string; changed: boolean; collision: boolean }>();
  const key = (value: string) => value.toLocaleLowerCase('en-US');

  for (const row of rows) {
    const id = BigInt(row.id);
    const base = (row.username ?? '').trim() || `user-${String(id)}`;
    let candidate = base;
    let suffix = 0;

    while (used.has(key(candidate))) {
      suffix += 1;
      candidate = `${base}-${String(id)}${suffix > 1 ? `-${suffix}` : ''}`;
    }

    used.add(key(candidate));
    result.set(id, {
      username: candidate,
      changed: candidate !== (row.username ?? ''),
      collision: suffix > 0,
    });
  }

  return result;
}

/**
 * V3 `DATETIME` is Asia/Kuala_Lumpur wall time. `dateStrings` keeps it as text; adding the offset yields the correct
 * instant, and the driver writes it as UTC. Null and the zero date become null.
 */
export function parseLocalDateTime(value: string | null | undefined, offset: string): Date | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.startsWith('0000-00-00')) return null;

  const parsed = new Date(`${trimmed.replace(' ', 'T')}${offset}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

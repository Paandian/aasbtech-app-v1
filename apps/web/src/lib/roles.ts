import type { RoleCode } from '@aasb/contracts';

/**
 * Display-only ordering, most significant first. It never grants anything: authorization checks a permission, never a
 * role name (see `apps/api/src/auth/require-permission.ts`). Roles outside this list (a newer or older V3 row) sort
 * after the known ones, alphabetically, so the UI still renders something sensible.
 */
const DISPLAY_ORDER: readonly RoleCode[] = [
  'super_admin',
  'admin',
  'director',
  'branchmanager',
  'manager',
  'account',
  'payroll_manager',
  'branchclerk',
  'payroll_clerk',
  'editor',
  'adjuster',
  'clerk',
];

const DISPLAY_RANK = new Map<string, number>(DISPLAY_ORDER.map((role, index) => [role, index]));

/** Legacy role codes that read as two words. */
const LABELS: Readonly<Record<string, string>> = {
  branchmanager: 'Branch Manager',
  branchclerk: 'Branch Clerk',
};

/** "super_admin" -> "Super Admin", "branchclerk" -> "Branch Clerk". */
export function roleLabel(role: string): string {
  if (!role) return 'No role';
  const label = LABELS[role];
  if (label) return label;
  return role.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/** Stable order for the session card and the header badge. */
export function sortRoles(roles: readonly string[]): string[] {
  return [...roles].sort((left, right) => {
    const leftRank = DISPLAY_RANK.get(left) ?? Number.POSITIVE_INFINITY;
    const rightRank = DISPLAY_RANK.get(right) ?? Number.POSITIVE_INFINITY;
    if (leftRank !== rightRank) return leftRank - rightRank;
    return left.localeCompare(right, 'en');
  });
}

/** The role the header badge shows, e.g. `super_admin` for a user who also has `manager`. */
export function primaryRole(roles: readonly string[]): string | undefined {
  return sortRoles(roles)[0];
}

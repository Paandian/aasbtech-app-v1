/**
 * The dedicated ADM-8 browser fixtures. The seed script creates these users and notices, the spec reads them, and the
 * teardown removes anything prefixed `zz_e2e_` or titled `E2E `. The password is only for a disposable test database.
 */
export const E2E_PREFIX = 'zz_e2e_';
export const E2E_PASSWORD = process.env['E2E_PASSWORD'] ?? 'E2eCheck!2026';

export const E2E_BRANCH = { code: 'E2E-HQ', name: 'E2E HQ' } as const;
export const E2E_DEPARTMENT = { code: 'E2E-DEPT', name: 'E2E Department' } as const;
export const E2E_INSURER = { code: 'E2E-INS', name: 'E2E Insurer' } as const;

export const E2E_USERS = {
  super: {
    username: 'zz_e2e_super',
    email: 'zz_e2e_super@example.test',
    full_name: 'E2E Super Administrator',
    role: 'super_admin',
    branch: false,
  },
  admin: {
    username: 'zz_e2e_admin',
    email: 'zz_e2e_admin@example.test',
    full_name: 'E2E Administrator',
    role: 'admin',
    branch: false,
  },
  manager: {
    username: 'zz_e2e_manager',
    email: 'zz_e2e_manager@example.test',
    full_name: 'E2E Manager',
    role: 'manager',
    branch: true,
  },
  ui: {
    username: 'zz_e2e_ui_user',
    email: 'zz_e2e_ui_user@example.test',
    full_name: 'E2E UI User',
    role: 'adjuster',
    branch: true,
  },
} as const;

export const E2E_BULLETINS = {
  everyone: 'E2E everyone notice',
  managers: 'E2E managers notice',
  adjusters: 'E2E adjusters notice',
  ui: 'E2E UI bulletin',
} as const;

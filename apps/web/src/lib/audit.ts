import { activityLabel } from './activity';

import type { AdminAuditRow, AdminAuditSource } from '@aasb/contracts';

const SECURITY_LABELS: Record<string, string> = {
  AUTH_SIGNIN: 'Signed in',
  AUTH_FAILED: 'Sign-in failed',
  AUTH_LOGOUT: 'Signed out',
  AUTH_RESET: 'Password reset',
  AUTH_PASSWORD_CHANGED: 'Password changed',
  AUTH_MFA_ENABLED: 'Two-factor enabled',
  ADMIN_USER_CREATED: 'User created',
  ADMIN_USER_INVITED: 'User invited',
  ADMIN_USER_UPDATED: 'User updated',
  ADMIN_USER_ACTIVATED: 'User reactivated',
  ADMIN_USER_DEACTIVATED: 'User deactivated',
  ADMIN_USER_PASSWORD_RESET: 'Reset link sent',
  ADMIN_USER_MFA_RESET: 'Two-factor reset',
  ADMIN_MASTER_CREATED: 'Master record created',
  ADMIN_MASTER_UPDATED: 'Master record updated',
  ADMIN_MASTER_DEACTIVATED: 'Master record deactivated',
  ADMIN_MASTER_REACTIVATED: 'Master record reactivated',
  ADMIN_BULLETIN_CREATED: 'Bulletin created',
  ADMIN_BULLETIN_UPDATED: 'Bulletin updated',
  ADMIN_BULLETIN_DEACTIVATED: 'Bulletin deactivated',
  ADMIN_BULLETIN_ACTIVATED: 'Bulletin activated',
  ADMIN_SETTING_UPDATED: 'System setting updated',
  ADMIN_EMAIL_TEST_SENT: 'Test email sent',
  ADMIN_OUTBOX_RETRIED: 'Outbox row requeued',
  ADMIN_SESSION_REVOKED: 'Session revoked',
  INTEGRATION_ROW_APPROVED: 'Integration row approved',
  INTEGRATION_ROW_REJECTED: 'Integration row rejected',
  INTEGRATION_ROW_BULK_REJECTED: 'Integration rows rejected in bulk',
  INTEGRATION_ROW_BULK_DELETED: 'Duplicate integration rows deleted',
  INTEGRATION_HOUSEKEEPING_PREVIEWED: 'Integration housekeeping previewed',
  INTEGRATION_HOUSEKEEPING_RUN: 'Integration housekeeping run',
};

function humanise(code: string): string {
  const words = code.replaceAll('_', ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function auditCode(row: AdminAuditRow): string {
  return row.kind === 'security' ? row.action : row.event_code;
}

export function auditActionLabel(row: AdminAuditRow): string {
  if (row.kind === 'casefile') return activityLabel(row.event_code);
  return SECURITY_LABELS[row.action] ?? humanise(row.action);
}

export function auditEntityLabel(row: AdminAuditRow): string {
  if (row.kind === 'casefile') return row.casefile_reference;
  if (!row.entity_type) return '—';
  const type = row.entity_type.replaceAll('-', ' ').replaceAll('_', ' ');
  const label = type.charAt(0).toUpperCase() + type.slice(1);
  return row.entity_id === null ? label : `${label} #${String(row.entity_id)}`;
}

export function auditSourceLabel(source: AdminAuditSource): string {
  if (source === 'MIGRATION') return 'Migrated';
  if (source === 'SYSTEM') return 'System';
  return 'API';
}

export function auditJson(value: unknown): string {
  if (value === null || value === undefined) return '';
  return JSON.stringify(value, null, 2);
}

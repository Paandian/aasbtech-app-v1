import type { PrismaClient } from '../generated/prisma/client.js';
import type { Logger } from 'pino';

/**
 * Administrative actions. The auth events live in `auth/audit.ts`; these are the management mutations, and they use the
 * same `audit_event` table so the global audit page has one source.
 */
export type AdminAuditAction =
  | 'ADMIN_USER_CREATED'
  | 'ADMIN_USER_INVITED'
  | 'ADMIN_USER_UPDATED'
  | 'ADMIN_USER_ACTIVATED'
  | 'ADMIN_USER_DEACTIVATED'
  | 'ADMIN_USER_PASSWORD_RESET'
  | 'ADMIN_USER_MFA_RESET'
  | 'ADMIN_MASTER_CREATED'
  | 'ADMIN_MASTER_UPDATED'
  | 'ADMIN_MASTER_DEACTIVATED'
  | 'ADMIN_MASTER_REACTIVATED'
  | 'ADMIN_SETTING_UPDATED'
  | 'ADMIN_EMAIL_TEST_SENT'
  | 'ADMIN_OUTBOX_RETRIED'
  | 'ADMIN_SESSION_REVOKED'
  | 'ADMIN_TENANT_UPDATED'
  | 'ADMIN_BULLETIN_CREATED'
  | 'ADMIN_BULLETIN_UPDATED'
  | 'ADMIN_BULLETIN_DEACTIVATED'
  | 'ADMIN_BULLETIN_ACTIVATED'
  | 'INTEGRATION_ROW_APPROVED'
  | 'INTEGRATION_ROW_REJECTED'
  | 'INTEGRATION_ROW_BULK_REJECTED'
  | 'INTEGRATION_ROW_BULK_DELETED'
  | 'INTEGRATION_HOUSEKEEPING_PREVIEWED'
  | 'INTEGRATION_HOUSEKEEPING_RUN';

export type AdminAuditEvent = {
  tenant_id: bigint;
  actor_user_id: bigint;
  action: AdminAuditAction;
  /** `user`, or the master entity (`branch`, `department`, …). */
  entity_type: string;
  entity_id: bigint | null;
  ip: string | undefined;
  user_agent: string | undefined;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
};

const SENSITIVE_KEY = /(password|secret|token|nric|credential)/i;

/**
 * Defence in depth: callers already avoid sending values, but a future field named `nric` must never land in the audit
 * payload in plaintext. Arrays and nested objects are walked; everything else passes through.
 */
export function redactAuditValue(value: unknown, key = ''): unknown {
  if (SENSITIVE_KEY.test(key)) return '[redacted]';
  if (Array.isArray(value)) return value.map((entry) => redactAuditValue(entry));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([entryKey, entry]) => [
        entryKey,
        redactAuditValue(entry, entryKey),
      ]),
    );
  }
  return value;
}

function clip(value: string | undefined, max: number): string | null {
  return value ? value.slice(0, max) : null;
}

/** Audit is a side effect: a successful admin change must not fail because the audit insert did. */
export async function recordAdminAudit(prisma: PrismaClient, logger: Logger, event: AdminAuditEvent): Promise<void> {
  try {
    await prisma.auditEvent.create({
      data: {
        tenant_id: event.tenant_id,
        actor_user_id: event.actor_user_id,
        action: event.action,
        entity_type: event.entity_type,
        entity_id: event.entity_id,
        ip: clip(event.ip, 45),
        user_agent: clip(event.user_agent, 255),
        ...(event.before ? { before: redactAuditValue(event.before) as object } : {}),
        ...(event.after ? { after: redactAuditValue(event.after) as object } : {}),
      },
    });
  } catch (error) {
    logger.error(
      { err: error, action: event.action, entity_id: event.entity_id?.toString() },
      'admin audit write failed',
    );
  }
}

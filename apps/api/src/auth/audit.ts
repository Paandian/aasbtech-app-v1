import type { PrismaClient } from '../generated/prisma/client.js';
import type { Logger } from 'pino';

/** The auth events required by srs/03-functional-spec/01 "Requirements for V4" item 8, plus the two account events. */
export type AuditAction =
  | 'AUTH_SIGNIN'
  | 'AUTH_FAILED'
  | 'AUTH_LOGOUT'
  | 'AUTH_RESET'
  | 'AUTH_PASSWORD_CHANGED'
  | 'AUTH_MFA_ENABLED'
  | 'AUTH_PROFILE_UPDATED'
  | 'AUTH_PHOTO_CHANGED'
  | 'AUTH_PHOTO_REMOVED';

export type AuditEvent = {
  tenant_id: bigint;
  actor_user_id: bigint | null;
  action: AuditAction;
  entity_id: bigint | null;
  ip: string | undefined;
  user_agent: string | undefined;
  /** Why something failed. Never contains a password, token or token hash. */
  after?: Record<string, string | number | boolean | null>;
};

function clip(value: string | undefined, max: number): string | null {
  return value ? value.slice(0, max) : null;
}

/**
 * Audit is a side effect, not a precondition: a successful sign-in must not fail because the audit insert did. A
 * failure is logged with its action, so a broken audit table is still visible.
 */
export async function recordAudit(prisma: PrismaClient, logger: Logger, event: AuditEvent): Promise<void> {
  try {
    const data = {
      tenant_id: event.tenant_id,
      actor_user_id: event.actor_user_id,
      action: event.action,
      entity_type: 'user',
      entity_id: event.entity_id,
      ip: clip(event.ip, 45),
      user_agent: clip(event.user_agent, 255),
    };

    await prisma.auditEvent.create({ data: event.after ? { ...data, after: event.after } : data });
  } catch (error) {
    logger.error({ err: error, action: event.action }, 'audit write failed');
  }
}

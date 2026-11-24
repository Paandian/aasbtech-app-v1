import type { Logger } from 'pino';

/** The columns the worker needs; `payload` is whatever the producer put there. */
export type OutboxNotification = {
  id: bigint;
  tenant_id: bigint;
  user_id: bigint;
  template_code: string;
  payload: unknown;
  attempts: number;
  user_email: string | null;
};

export type NotificationSender = {
  send(notification: OutboxNotification): Promise<void>;
};

/** Enough to tell "which address" apart in a log without writing the address itself. */
function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  return `${local.slice(0, 1)}***@${domain}`;
}

/**
 * Development sender. It proves the queue end to end without SMTP, which does not arrive until P3-15. A missing
 * recipient address throws on purpose: that notification should end up FAILED in the table, not disappear quietly.
 */
export function createLogNotificationSender(logger: Logger): NotificationSender {
  return {
    async send(notification) {
      if (!notification.user_email) {
        throw new Error(`recipient ${String(notification.user_id)} has no email address`);
      }

      logger.info(
        {
          notification_id: String(notification.id),
          template_code: notification.template_code,
          to: maskEmail(notification.user_email),
        },
        'notification delivered (log sender)',
      );
    },
  };
}

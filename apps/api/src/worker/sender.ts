import { escapeHtml, formatPayload, humanizeCode, maskEmail } from '../mail/format.js';
import { createSmtpTransport } from '../mail/transport.js';

import type { MailSettings } from '../mail/settings.js';
import type { MailMessage, MailTransport } from '../mail/transport.js';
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

function notificationMessage(notification: OutboxNotification, webUrl: string): MailMessage {
  const subject = `AASB: ${humanizeCode(notification.template_code)}`;
  const details = formatPayload(notification.payload);

  const text = [
    'You have a new notification from the AASB Online Reporting System.',
    ...(details.length > 0 ? ['', ...details] : []),
    '',
    `Open: ${webUrl}`,
  ].join('\n');

  const html = [
    '<p>You have a new notification from the AASB Online Reporting System.</p>',
    ...(details.length > 0 ? [`<ul>${details.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>`] : []),
    `<p><a href="${escapeHtml(webUrl)}">Open the system</a></p>`,
  ].join('');

  return { to: notification.user_email ?? '', subject, text, html };
}

export function createSmtpNotificationSender(transport: MailTransport, webUrl: string): NotificationSender {
  return {
    async send(notification) {
      if (!notification.user_email) {
        throw new Error(`recipient ${String(notification.user_id)} has no email address`);
      }
      await transport.send(notificationMessage(notification, webUrl));
    },
  };
}

/**
 * Development sender. It proves the queue end to end without SMTP, which is selected by `MAIL_TRANSPORT=log`. A missing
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

export function createNotificationSender(settings: MailSettings, logger: Logger): NotificationSender {
  if (settings.transport === 'smtp') {
    return createSmtpNotificationSender(createSmtpTransport(settings.smtp), settings.webUrl);
  }
  return createLogNotificationSender(logger);
}

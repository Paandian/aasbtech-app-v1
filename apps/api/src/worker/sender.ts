import { escapeHtml, formatPayload, humanizeCode, maskEmail } from '../mail/format.js';
import { createSmtpTransport } from '../mail/transport.js';
import { TAT_DIGEST_TEMPLATE } from '../notifications/tat-digest.js';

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
    'Anda mempunyai pemberitahuan baharu daripada Sistem Pelaporan Dalam Talian AASB.',
    ...(details.length > 0 ? ['', ...details] : []),
    '',
    `Open: ${webUrl}`,
  ].join('\n');

  const html = [
    '<p>You have a new notification from the AASB Online Reporting System.</p>',
    '<p lang="ms">Anda mempunyai pemberitahuan baharu daripada Sistem Pelaporan Dalam Talian AASB.</p>',
    ...(details.length > 0 ? [`<ul>${details.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>`] : []),
    `<p><a href="${escapeHtml(webUrl)}">Open the system</a></p>`,
  ].join('');

  return { to: notification.user_email ?? '', subject, text, html };
}

type DigestFile = { reference?: unknown; days_open?: unknown; max_days?: unknown };

function digestFiles(payload: unknown): { files: DigestFile[]; count: number; date: string; remaining: number } {
  const value = typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>) : {};
  const files = Array.isArray(value['files']) ? (value['files'] as DigestFile[]) : [];
  const count = typeof value['count'] === 'number' ? value['count'] : files.length;
  const date = typeof value['date'] === 'string' ? value['date'] : '';
  const remaining = typeof value['remaining'] === 'number' ? value['remaining'] : 0;
  return { files, count, date, remaining };
}

/** The nightly TAT digest has its own bilingual message so the list is readable, not a JSON payload. */
function tatDigestMessage(notification: OutboxNotification, webUrl: string): MailMessage {
  const { files, count, date, remaining } = digestFiles(notification.payload);
  const subject = `AASB: ${String(count)} overdue file${count === 1 ? '' : 's'} / fail lewat`;
  const fileLines = files.map((file) => {
    const reference = typeof file.reference === 'string' ? file.reference : 'Casefile';
    const days = typeof file.days_open === 'number' ? file.days_open : 0;
    const max = typeof file.max_days === 'number' ? file.max_days : 0;
    return `${reference} - ${String(days)} days (TAT ${String(max)})`;
  });

  const text = [
    `Overdue files as at ${date}: ${String(count)}`,
    `Fail lewat setakat ${date}: ${String(count)}`,
    '',
    ...fileLines,
    ...(remaining > 0 ? [`...and ${String(remaining)} more. / ...dan ${String(remaining)} lagi.`] : []),
    '',
    `Open: ${webUrl}`,
  ].join('\n');

  const html = [
    '<h2>Overdue files / Fail lewat</h2>',
    `<p><strong>${escapeHtml(date)}</strong> - ${String(count)} file${count === 1 ? '' : 's'} overdue / ${String(count)} fail lewat</p>`,
    `<ul>${files
      .map((file) => {
        const reference = typeof file.reference === 'string' ? file.reference : 'Casefile';
        const days = typeof file.days_open === 'number' ? file.days_open : 0;
        const max = typeof file.max_days === 'number' ? file.max_days : 0;
        return `<li>${escapeHtml(reference)} - ${String(days)} days (TAT ${String(max)})</li>`;
      })
      .join('')}</ul>`,
    ...(remaining > 0 ? [`<p>...and ${String(remaining)} more. / ...dan ${String(remaining)} lagi.</p>`] : []),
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
      const message =
        notification.template_code === TAT_DIGEST_TEMPLATE
          ? tatDigestMessage(notification, webUrl)
          : notificationMessage(notification, webUrl);
      await transport.send(message);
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

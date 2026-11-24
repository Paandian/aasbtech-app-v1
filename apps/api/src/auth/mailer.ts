import { escapeHtml, maskEmail } from '../mail/format.js';
import { createSmtpTransport } from '../mail/transport.js';

import type { MailSettings } from '../mail/settings.js';
import type { MailTransport } from '../mail/transport.js';
import type { Logger } from 'pino';

/** The one message auth needs. */
export type Mailer = {
  sendPasswordReset(to: string, link: string): Promise<void>;
};

function resetMessage(to: string, link: string) {
  const subject = 'Reset your AASB password';
  const text = [
    'A password reset was requested for your AASB account.',
    '',
    'Open this link to choose a new password:',
    link,
    '',
    'The link expires shortly and can be used once. If you did not request it, ignore this email.',
  ].join('\n');

  const html = [
    '<p>A password reset was requested for your AASB account.</p>',
    `<p><a href="${escapeHtml(link)}">Choose a new password</a></p>`,
    '<p>The link expires shortly and can be used once. If you did not request it, ignore this email.</p>',
  ].join('');

  return { to, subject, text, html };
}

export function createSmtpMailer(transport: MailTransport): Mailer {
  return {
    async sendPasswordReset(to, link) {
      await transport.send(resetMessage(to, link));
    },
  };
}

/**
 * Development mailer: writes the link to the log instead of sending it. The token is in the link, so this must never be
 * selected in production — `MAIL_TRANSPORT=smtp` is the staging/production setting.
 */
export function createLogMailer(logger: Logger): Mailer {
  return {
    async sendPasswordReset(to, link) {
      logger.info({ to: maskEmail(to), link }, 'password reset link (development mailer)');
    },
  };
}

export function createMailer(settings: MailSettings, logger: Logger): Mailer {
  if (settings.transport === 'smtp') {
    return createSmtpMailer(createSmtpTransport(settings.smtp));
  }
  return createLogMailer(logger);
}

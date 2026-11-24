import nodemailer from 'nodemailer';

import type { SmtpSettings } from './settings.js';

export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string;
};

export type MailTransport = {
  send(message: MailMessage): Promise<void>;
};

/**
 * One nodemailer transport per process. It does not connect until the first message, so a misconfigured SMTP host
 * fails the send (and the notification retries) rather than blocking boot.
 */
export function createSmtpTransport(settings: SmtpSettings): MailTransport {
  if (!settings.host) {
    throw new Error('SMTP_HOST is required when MAIL_TRANSPORT=smtp');
  }

  const transporter = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    ...(settings.user ? { auth: { user: settings.user, pass: settings.password ?? '' } } : {}),
  });

  return {
    async send(message) {
      await transporter.sendMail({
        from: settings.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      });
    },
  };
}

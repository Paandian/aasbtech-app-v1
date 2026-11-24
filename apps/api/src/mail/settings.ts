import type { Env } from '../config.js';

export type MailTransportKind = 'log' | 'smtp';

export type SmtpSettings = {
  host: string;
  port: number;
  secure: boolean;
  user: string | undefined;
  password: string | undefined;
  from: string;
};

export type MailSettings = {
  transport: MailTransportKind;
  from: string;
  webUrl: string;
  smtp: SmtpSettings;
};

export function mailSettingsFromEnv(env: Env): MailSettings {
  const from = env.SMTP_FROM ?? 'AASB Online <no-reply@localhost>';

  return {
    transport: env.MAIL_TRANSPORT,
    from,
    webUrl: env.APP_WEB_URL,
    smtp: {
      host: env.SMTP_HOST ?? '',
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      user: env.SMTP_USER,
      password: env.SMTP_PASSWORD,
      from,
    },
  };
}

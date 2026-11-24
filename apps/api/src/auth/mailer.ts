import type { Logger } from 'pino';

/** The one message auth needs. A real SMTP implementation replaces the log mailer in server.ts. */
export type Mailer = {
  sendPasswordReset(to: string, link: string): Promise<void>;
};

/**
 * Development mailer: writes the link to the log instead of sending it. The token is in the link, so this must never be
 * wired in production — replace it with an SMTP implementation before staging (P3-15).
 */
export function createLogMailer(logger: Logger): Mailer {
  return {
    async sendPasswordReset(to, link) {
      logger.info({ to, link }, 'password reset link (development mailer)');
    },
  };
}

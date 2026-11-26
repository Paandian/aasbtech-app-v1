import { AppError } from '../http/errors.js';
import { maskEmail } from '../mail/format.js';
import { createSmtpTransport } from '../mail/transport.js';

import { recordAdminAudit } from './audit.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { MailSettings } from '../mail/settings.js';
import type { AdminRequestContext } from './users.js';
import type { AdminEmailInfo, AdminEmailTest, AdminEmailTestResult } from '@aasb/contracts';
import type { Logger } from 'pino';

/**
 * Email operations. The transport and sender are deployment configuration (D6); this service only reports them and
 * sends a test message through the same transport. SMTP credentials never leave the process.
 */
export type AdminEmailService = {
  info(auth: AuthContext): Promise<AdminEmailInfo>;
  sendTest(auth: AuthContext, input: AdminEmailTest, context: AdminRequestContext): Promise<AdminEmailTestResult>;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createAdminEmailService(
  prisma: PrismaClient,
  deps: { logger: Logger; mail: MailSettings },
): AdminEmailService {
  async function testRecipient(tenantId: bigint): Promise<string | null> {
    const row = await prisma.setting.findFirst({
      where: { tenant_id: tenantId, key: 'email.test_recipient' },
      select: { value: true },
    });
    return typeof row?.value === 'string' && row.value.trim().length > 0 ? row.value.trim() : null;
  }

  return {
    async info(auth) {
      const recipient = await testRecipient(auth.tenant_id);
      return {
        transport: deps.mail.transport,
        from: deps.mail.from,
        web_url: deps.mail.webUrl,
        smtp:
          deps.mail.transport === 'smtp'
            ? {
                host: deps.mail.smtp.host,
                port: deps.mail.smtp.port,
                secure: deps.mail.smtp.secure,
                has_auth: Boolean(deps.mail.smtp.user),
              }
            : null,
        test_recipient: recipient,
      };
    },

    async sendTest(auth, input, context) {
      const caller = await prisma.user.findFirst({
        where: { id: auth.user_id, tenant_id: auth.tenant_id, deleted_at: null },
        select: { email: true },
      });
      const stored = await testRecipient(auth.tenant_id);
      const to = input.to ?? stored ?? caller?.email ?? null;
      if (to === null) {
        throw AppError.businessRule('There is no test recipient. Enter an address or set a default recipient.');
      }
      if (!EMAIL_PATTERN.test(to)) {
        throw AppError.businessRule('Enter a valid email address');
      }

      let result: AdminEmailTestResult;
      if (deps.mail.transport === 'log') {
        deps.logger.info({ to: maskEmail(to), from: deps.mail.from }, 'test email (log transport)');
        result = {
          transport: 'log',
          to,
          sent: false,
          logged: true,
          message: 'Test email written to the API log. This deployment uses the log mail transport.',
        };
      } else {
        try {
          const transport = createSmtpTransport(deps.mail.smtp);
          await transport.send({
            to,
            subject: 'AASB test email',
            text: [
              'This is a test email from the AASB Online Reporting System.',
              '',
              `Sender: ${deps.mail.from}`,
              `Sent at: ${new Date().toISOString()}`,
            ].join('\n'),
          });
          result = {
            transport: 'smtp',
            to,
            sent: true,
            logged: false,
            message: 'Test email sent through the configured SMTP transport.',
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          deps.logger.error({ err: error, to: maskEmail(to) }, 'test email failed');
          result = {
            transport: 'smtp',
            to,
            sent: false,
            logged: false,
            message: `SMTP send failed: ${message}`,
          };
        }
      }

      await recordAdminAudit(prisma, deps.logger, {
        tenant_id: auth.tenant_id,
        actor_user_id: auth.user_id,
        action: 'ADMIN_EMAIL_TEST_SENT',
        entity_type: 'email',
        entity_id: null,
        ip: context.ip,
        user_agent: context.user_agent,
        after: { transport: result.transport, to: result.to, sent: result.sent },
      });

      return result;
    },
  };
}

import { describe, expect, it, vi } from 'vitest';

import { createLogMailer, createSmtpMailer } from './mailer.js';

import type { MailTransport } from '../mail/transport.js';
import type { Logger } from 'pino';

describe('password reset mailer', () => {
  it('sends a plain-text and HTML message with the link', async () => {
    const transport: MailTransport = { send: vi.fn(async () => undefined) };
    const link = 'https://staging.example.com/reset?token=abc123';

    await createSmtpMailer(transport).sendPasswordReset('admin@aasb.local', link);

    expect(transport.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'admin@aasb.local',
        subject: expect.stringContaining('Reset'),
        text: expect.stringContaining(link),
        html: expect.stringContaining(link),
      }),
    );
  });

  it('logs the link in development instead of sending it', async () => {
    const info = vi.fn();
    const logger = { info } as unknown as Logger;

    await createLogMailer(logger).sendPasswordReset('admin@aasb.local', 'https://staging/reset?token=abc');

    expect(info).toHaveBeenCalledWith(
      { to: 'a***@aasb.local', link: 'https://staging/reset?token=abc' },
      expect.any(String),
    );
  });
});

import { describe, expect, it, vi } from 'vitest';

import { createLogNotificationSender, createSmtpNotificationSender } from './sender.js';

import type { MailTransport } from '../mail/transport.js';
import type { OutboxNotification } from './sender.js';
import type { Logger } from 'pino';

const notification: OutboxNotification = {
  id: 9n,
  tenant_id: 1n,
  user_id: 7n,
  template_code: 'CASE_ASSIGNED',
  payload: { casefile_id: 42 },
  attempts: 1,
  user_email: 'manager@aasb.local',
};

describe('log notification sender', () => {
  it('logs the template and a masked address, never the payload or the full email', async () => {
    const info = vi.fn();
    const logger = { info } as unknown as Logger;

    await createLogNotificationSender(logger).send(notification);

    expect(info).toHaveBeenCalledWith(
      { notification_id: '9', template_code: 'CASE_ASSIGNED', to: 'm***@aasb.local' },
      expect.any(String),
    );
  });

  it('throws for a recipient with no address, so the row ends up FAILED', async () => {
    const logger = { info: vi.fn() } as unknown as Logger;

    await expect(createLogNotificationSender(logger).send({ ...notification, user_email: null })).rejects.toThrow(
      /no email address/,
    );
  });
});

describe('smtp notification sender', () => {
  it('sends the template subject and the payload fields', async () => {
    const transport: MailTransport = { send: vi.fn(async () => undefined) };
    const sender = createSmtpNotificationSender(transport, 'https://staging.example.com');

    await sender.send(notification);

    expect(transport.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'manager@aasb.local',
        subject: 'AASB: Case Assigned',
        text: expect.stringContaining('Casefile id: 42'),
        html: expect.stringContaining('Casefile id: 42'),
      }),
    );
  });

  it('refuses a recipient with no address instead of sending to nobody', async () => {
    const transport: MailTransport = { send: vi.fn(async () => undefined) };
    const sender = createSmtpNotificationSender(transport, 'https://staging.example.com');

    await expect(sender.send({ ...notification, user_email: null })).rejects.toThrow(/no email address/);
    expect(transport.send).not.toHaveBeenCalled();
  });
});

import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createSmtpNotificationSender } from '../apps/api/src/worker/sender.js';

import type { MailMessage, MailTransport } from '../apps/api/src/mail/transport.js';

/**
 * Render the TAT digest through the real worker sender without contacting SMTP. The preview is written to the OS temp
 * directory so nothing generated enters the repository.
 */
const messages: MailMessage[] = [];
const transport: MailTransport = {
  async send(message) {
    messages.push(message);
  },
};

const sender = createSmtpNotificationSender(transport, 'https://v4.aasbtech.com');
await sender.send({
  id: 1n,
  tenant_id: 1n,
  user_id: 1n,
  attempts: 0,
  user_email: 'wp.manager@example.test',
  template_code: 'TAT_OVERDUE_DIGEST',
  payload: {
    date: '2026-11-29',
    count: 3,
    remaining: 0,
    files: [
      { casefile_id: 238223, reference: 'AA/TPBI/ST/238223/26/JB', days_open: 13, max_days: 10 },
      { casefile_id: 238355, reference: 'AA/TPBI/BI/238355/26/JB', days_open: 11, max_days: 10 },
      { casefile_id: 238437, reference: 'AA/TPBI/MISC/238437/26/JB', days_open: 10, max_days: 10 },
    ],
  },
});

const message = messages[0];
if (!message) throw new Error('the sender did not render a message');

const outputDir = join(tmpdir(), 'aasb-tat-digest');
await mkdir(outputDir, { recursive: true });
const textPath = join(outputDir, 'sample.txt');
const htmlPath = join(outputDir, 'sample.html');
await Promise.all([writeFile(textPath, message.text, 'utf8'), writeFile(htmlPath, message.html ?? '', 'utf8')]);

console.log(`Subject: ${message.subject}`);
console.log('');
console.log(message.text);
console.log('');
console.log(`HTML preview: ${htmlPath}`);

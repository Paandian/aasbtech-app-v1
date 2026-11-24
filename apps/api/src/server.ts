import './env-file.js';

import { createApp } from './app.js';
import { createMailer } from './auth/mailer.js';
import { createAuthService } from './auth/service.js';
import { authSettingsFromEnv } from './auth/settings.js';
import { env } from './config.js';
import { createPrismaClient } from './db/prisma.js';
import { logger } from './logger.js';
import { mailSettingsFromEnv } from './mail/settings.js';

const prisma = createPrismaClient();
const authSettings = authSettingsFromEnv(env);
const mailer = createMailer(mailSettingsFromEnv(env), logger);
const auth = createAuthService({ prisma, logger, settings: authSettings, mailer });
const app = createApp({ prisma, logger, auth: { service: auth, settings: authSettings } });

const server = app.listen(env.PORT, env.API_HOST, () => {
  logger.info({ host: env.API_HOST, port: env.PORT }, 'api listening');
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');

  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  await prisma.$disconnect();
}

process.on('SIGINT', () => {
  void shutdown('SIGINT').then(() => process.exit(0));
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM').then(() => process.exit(0));
});
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'unhandled rejection');
});
process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, 'uncaught exception');
  process.exit(1);
});

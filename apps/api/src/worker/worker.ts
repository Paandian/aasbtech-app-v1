import '../env-file.js';

import { env } from '../config.js';
import { createPrismaClient } from '../db/prisma.js';
import { logger } from '../logger.js';
import { mailSettingsFromEnv } from '../mail/settings.js';

import { claimOutboxBatch, requeueStaleSending, runOutboxOnce } from './outbox.js';
import { createNotificationSender } from './sender.js';

const prisma = createPrismaClient();
const sender = createNotificationSender(mailSettingsFromEnv(env), logger);

// A previous process may have died between claim and delivery. Single worker, so these are ours to finish.
await requeueStaleSending(prisma, logger);

function runOnce() {
  return runOutboxOnce({
    prisma,
    logger,
    sender,
    claimBatch: () =>
      claimOutboxBatch(prisma, {
        batchSize: env.OUTBOX_BATCH_SIZE,
        maxAttempts: env.OUTBOX_MAX_ATTEMPTS,
      }),
    now: () => new Date(),
    maxAttempts: env.OUTBOX_MAX_ATTEMPTS,
  });
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }

    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function runForever(): Promise<void> {
  const controller = new AbortController();
  const stop = (signal: string) => {
    logger.info({ signal }, 'worker shutting down');
    controller.abort();
  };

  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));

  logger.info({ interval_ms: env.OUTBOX_POLL_INTERVAL_MS }, 'worker started');

  while (!controller.signal.aborted) {
    try {
      const result = await runOnce();
      if (result.claimed > 0) logger.info(result, 'outbox batch processed');
    } catch (error) {
      // Keep polling: a transient database error must not take the worker down.
      logger.error({ err: error }, 'outbox batch failed');
    }

    if (controller.signal.aborted) break;
    await sleep(env.OUTBOX_POLL_INTERVAL_MS, controller.signal);
  }

  await prisma.$disconnect();
  logger.info('worker stopped');
}

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'unhandled rejection');
});
process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, 'uncaught exception');
  process.exit(1);
});

if (process.argv.includes('--once')) {
  try {
    const result = await runOnce();
    logger.info(result, 'outbox run complete');
  } catch (error) {
    logger.error({ err: error }, 'outbox run failed');
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
} else {
  await runForever();
}

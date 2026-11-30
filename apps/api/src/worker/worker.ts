import '../env-file.js';

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runClaimCalendar } from '../claims/calendar.js';
import { env } from '../config.js';
import { createPrismaClient } from '../db/prisma.js';
import { runMerimenHousekeepingJobOnce, runMerimenJobOnce } from '../integrations/merimen-job.js';
import { logger } from '../logger.js';
import { mailSettingsFromEnv } from '../mail/settings.js';
import { runTatDigestOnce, TAT_DIGEST_JOB } from '../notifications/tat-digest.js';
import { createDocumentStorage } from '../storage/storage.js';

import { claimOutboxBatch, requeueStaleSending, runOutboxOnce } from './outbox.js';
import { createNotificationSender } from './sender.js';

const prisma = createPrismaClient();
const sender = createNotificationSender(mailSettingsFromEnv(env), logger);
const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const documentStorage = createDocumentStorage({
  root: resolve(repositoryRoot, env.DOCS_ROOT),
  ...(env.DOCS_ACCEL_PREFIX ? { accelPrefix: env.DOCS_ACCEL_PREFIX } : {}),
});

const CALENDAR_INTERVAL_MS = 60_000;
let lastCalendarAt = 0;
const TAT_DIGEST_INTERVAL_MS = 60_000;
let lastTatDigestAt = 0;
const MERIMEN_INTERVAL_MS = env.MERIMEN_INTERVAL_MS;
/** V3 started 60 seconds after boot; keep that grace period, then run hourly. */
let lastMerimenAt = Date.now() - MERIMEN_INTERVAL_MS + 60_000;
let merimenRunning = false;
const MERIMEN_HOUSEKEEPING_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** Start the first automatic run a day after boot; the admin can preview/run it immediately. */
let lastHousekeepingAt = Date.now();
let housekeepingRunning = false;

/** The calendar is minute-granular; most calls do no writes, so a job run is recorded only when something moved. */
async function runCalendarOnce(): Promise<void> {
  const now = new Date();
  if (now.getTime() - lastCalendarAt < CALENDAR_INTERVAL_MS) return;
  lastCalendarAt = now.getTime();

  const result = await runClaimCalendar(prisma, now);
  const actions =
    result.activated + result.locked + result.managerForwarded + result.payrollForwarded + result.deadlinesSet;
  if (actions === 0) return;

  const run = await prisma.jobRun.create({ data: { job_code: 'claims.calendar' } });
  await prisma.jobRun.update({
    where: { id: run.id },
    data: { status: 'OK', finished_at: new Date(), stats: result },
  });
  logger.info(result, 'claim calendar processed');
}

/** The TAT digest switch is off by default, so most calls read one setting and do nothing. */
async function runTatDigestJobOnce(): Promise<void> {
  const now = new Date();
  if (now.getTime() - lastTatDigestAt < TAT_DIGEST_INTERVAL_MS) return;
  lastTatDigestAt = now.getTime();

  const result = await runTatDigestOnce(prisma, now);
  if (result.recipients === 0) return;

  const run = await prisma.jobRun.create({ data: { job_code: TAT_DIGEST_JOB } });
  await prisma.jobRun.update({
    where: { id: run.id },
    data: { status: 'OK', finished_at: new Date(), stats: result },
  });
  logger.info(result, 'TAT digest queued');
}

/** The Merimen switch is off by default. A local/UAT run can use the dedicated one-shot command. */
async function runMerimenJob(): Promise<void> {
  const now = new Date();
  if (merimenRunning || now.getTime() - lastMerimenAt < MERIMEN_INTERVAL_MS) return;
  lastMerimenAt = now.getTime();
  merimenRunning = true;
  try {
    await runMerimenJobOnce({
      prisma,
      storage: documentStorage,
      env,
      logger,
      repositoryRoot,
      now,
    });
  } finally {
    merimenRunning = false;
  }
}

/** Runs at most once a day; the same manual action is available on the Integrations page. */
async function runMerimenHousekeepingJob(): Promise<void> {
  const now = new Date();
  if (housekeepingRunning || now.getTime() - lastHousekeepingAt < MERIMEN_HOUSEKEEPING_INTERVAL_MS) return;
  lastHousekeepingAt = now.getTime();
  housekeepingRunning = true;
  try {
    await runMerimenHousekeepingJobOnce({
      prisma,
      storage: documentStorage,
      env,
      logger,
      repositoryRoot,
      dryRun: false,
      now,
    });
  } finally {
    housekeepingRunning = false;
  }
}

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

    try {
      await runCalendarOnce();
    } catch (error) {
      logger.error({ err: error }, 'claim calendar failed');
    }

    try {
      await runTatDigestJobOnce();
    } catch (error) {
      logger.error({ err: error }, 'TAT digest failed');
    }

    try {
      await runMerimenJob();
    } catch (error) {
      logger.error({ err: error }, 'Merimen ingest failed');
    }

    try {
      await runMerimenHousekeepingJob();
    } catch (error) {
      logger.error({ err: error }, 'Merimen housekeeping failed');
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
    const calendar = await runClaimCalendar(prisma);
    logger.info(calendar, 'claim calendar run complete');
    const digest = await runTatDigestOnce(prisma);
    logger.info(digest, 'TAT digest run complete');
    const merimen = await runMerimenJobOnce({
      prisma,
      storage: documentStorage,
      env,
      logger,
      repositoryRoot,
    });
    logger.info(merimen, 'Merimen ingest run complete');
    const housekeeping = await runMerimenHousekeepingJobOnce({
      prisma,
      storage: documentStorage,
      env,
      logger,
      repositoryRoot,
      dryRun: true,
    });
    logger.info(housekeeping, 'Merimen housekeeping preview complete');
  } catch (error) {
    logger.error({ err: error }, 'outbox run failed');
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
} else {
  await runForever();
}

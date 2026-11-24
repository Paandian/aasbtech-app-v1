import type { PrismaClient } from '../generated/prisma/client.js';
import type { NotificationSender, OutboxNotification } from './sender.js';
import type { Logger } from 'pino';

export const OUTBOX_JOB_CODE = 'outbox.email';

export type ClaimedNotification = OutboxNotification;

export type ClaimOptions = {
  batchSize: number;
  maxAttempts: number;
};

/**
 * Claims a batch for this worker and marks it SENDING in the same transaction.
 *
 * `FOR UPDATE SKIP LOCKED` is the whole queue: a second worker would step over these rows instead of blocking, and the
 * transaction is the point where the claim becomes visible. `attempts` is incremented at claim time, so a crash still
 * counts against the retry budget.
 *
 * Only EMAIL rows are claimed. BELL rows are the in-app feed; the client reads them and sets `read_at`.
 */
export async function claimOutboxBatch(prisma: PrismaClient, options: ClaimOptions): Promise<ClaimedNotification[]> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<ClaimedNotification[]>`
      SELECT n.id,
             n.tenant_id,
             n.user_id,
             n.template_code,
             n.payload,
             n.attempts,
             u.email AS user_email
      FROM notification AS n
      LEFT JOIN \`user\` AS u ON u.id = n.user_id
      WHERE n.channel = 'EMAIL'
        AND n.status IN ('QUEUED', 'FAILED')
        AND n.scheduled_at <= UTC_TIMESTAMP(3)
        AND n.attempts < ${options.maxAttempts}
      ORDER BY n.scheduled_at ASC, n.id ASC
      LIMIT ${options.batchSize}
      FOR UPDATE SKIP LOCKED
    `;

    if (rows.length === 0) return [];

    await tx.notification.updateMany({
      where: { id: { in: rows.map((row) => row.id) } },
      data: { status: 'SENDING', attempts: { increment: 1 } },
    });

    return rows.map((row) => ({ ...row, attempts: row.attempts + 1 }));
  });
}

const MINUTE_MS = 60_000;

/** 1 min after the first failure, then 2, 4, 8, capped at an hour. Deterministic, so the tests can assert it. */
export function retryDelayMs(attempts: number): number {
  const exponent = Math.max(0, attempts - 1);
  return Math.min(2 ** exponent * MINUTE_MS, 60 * MINUTE_MS);
}

/**
 * Any SENDING row at startup belongs to a previous process: this deployment runs exactly one worker
 * (srs/to-be/01 "worker — one instance"). Requeueing them makes a crash at any point at-least-once, never lost.
 */
export async function requeueStaleSending(prisma: PrismaClient, logger: Logger): Promise<number> {
  const { count } = await prisma.notification.updateMany({
    where: { status: 'SENDING' },
    data: { status: 'QUEUED', last_error: 'requeued after worker restart' },
  });

  if (count > 0) {
    logger.warn({ count }, 'requeued notifications left SENDING by a previous run');
  }

  return count;
}

export type OutboxResult = {
  claimed: number;
  sent: number;
  failed: number;
};

export type OutboxDeps = {
  prisma: PrismaClient;
  logger: Logger;
  sender: NotificationSender;
  claimBatch: () => Promise<ClaimedNotification[]>;
  now: () => Date;
  maxAttempts: number;
};

/** Runs one batch: claim, deliver one by one, record SENT/FAILED, and keep one `job_run` per non-empty batch. */
export async function runOutboxOnce(deps: OutboxDeps): Promise<OutboxResult> {
  const claimed = await deps.claimBatch();
  if (claimed.length === 0) return { claimed: 0, sent: 0, failed: 0 };

  let run: { id: bigint };
  try {
    run = await deps.prisma.jobRun.create({ data: { job_code: OUTBOX_JOB_CODE } });
  } catch (error) {
    // Without a run row the batch would sit in SENDING until the next restart; hand it back instead.
    await deps.prisma.notification.updateMany({
      where: { id: { in: claimed.map((notification) => notification.id) } },
      data: { status: 'QUEUED' },
    });
    throw error;
  }

  let sent = 0;
  let failed = 0;

  try {
    for (const notification of claimed) {
      try {
        await deps.sender.send(notification);
        await deps.prisma.notification.update({
          where: { id: notification.id },
          data: { status: 'SENT', sent_at: deps.now(), last_error: null },
        });
        sent += 1;
      } catch (error) {
        failed += 1;
        const message = error instanceof Error ? error.message : String(error);
        const exhausted = notification.attempts >= deps.maxAttempts;
        const at = deps.now();

        await deps.prisma.notification.update({
          where: { id: notification.id },
          data: {
            status: 'FAILED',
            last_error: message.slice(0, 1000),
            ...(exhausted ? {} : { scheduled_at: new Date(at.getTime() + retryDelayMs(notification.attempts)) }),
          },
        });

        deps.logger.warn(
          { err: error, notification_id: String(notification.id), attempts: notification.attempts, exhausted },
          'notification delivery failed',
        );
      }
    }
  } catch (error) {
    await finishRun(deps, run.id, { claimed: claimed.length, sent, failed }, error);
    throw error;
  }

  const result = { claimed: claimed.length, sent, failed };
  await finishRun(deps, run.id, result);
  return result;
}

async function finishRun(deps: OutboxDeps, runId: bigint, result: OutboxResult, error?: unknown): Promise<void> {
  await deps.prisma.jobRun.update({
    where: { id: runId },
    data: {
      finished_at: deps.now(),
      status: error || result.failed > 0 ? 'FAILED' : 'OK',
      stats: result,
      ...(error ? { error: (error instanceof Error ? error.message : String(error)).slice(0, 2000) } : {}),
    },
  });
}

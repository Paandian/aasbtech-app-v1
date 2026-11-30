import { loadMerimenRetention, MERIMEN_HOUSEKEEPING_JOB, runMerimenHousekeeping } from './merimen-housekeeping.js';
import { ingestMerimenFiles, merimenSourceFromEnv } from './merimen-ingest.js';

import type { PrismaClient } from '../generated/prisma/client.js';
import type { DocumentStorage } from '../storage/storage.js';
import type { Logger } from 'pino';

export const MERIMEN_JOB = 'merimen.ingest';
const TIMEOUT_MS = 15 * 60 * 1000;

export type MerimenJobEnv = {
  MERIMEN_ENABLED: boolean;
  MERIMEN_SOURCE: 'local' | 'sftp';
  MERIMEN_LOCAL_ROOT: string;
  MERIMEN_SFTP_HOST?: string | undefined;
  MERIMEN_SFTP_PORT: number;
  MERIMEN_SFTP_USERNAME?: string | undefined;
  MERIMEN_SFTP_PASSWORD?: string | undefined;
  MERIMEN_SFTP_INCOMING_DIR: string;
  MERIMEN_SFTP_TEMP_DIR: string;
  MERIMEN_SFTP_PROCESSED_DIR: string;
  MERIMEN_SFTP_ERROR_DIR: string;
  MERIMEN_MAX_FILE_BYTES: number;
};

function settingOn(value: unknown): boolean {
  return value === true;
}

/**
 * One Merimen run. The worker calls this on its interval; the CLI calls it with `force` for local/UAT tests.
 * The switch is the same `jobs.merimen.enabled` setting the admin UI writes.
 */
export async function runMerimenJobOnce(input: {
  prisma: PrismaClient;
  storage: DocumentStorage;
  env: MerimenJobEnv;
  logger: Logger;
  repositoryRoot: string;
  force?: boolean;
  now?: Date;
}): Promise<{ tenants: number; files: number; rows: number; skipped: number; failed: number; errors: string[] }> {
  if (!input.force && !input.env.MERIMEN_ENABLED) {
    return { tenants: 0, files: 0, rows: 0, skipped: 0, failed: 0, errors: [] };
  }

  const settings = await input.prisma.setting.findMany({
    where: { key: 'jobs.merimen.enabled' },
    select: { tenant_id: true, value: true },
  });
  const enabled = new Set(
    settings.filter((row) => row.tenant_id !== null && settingOn(row.value)).map((row) => String(row.tenant_id)),
  );

  const tenants = input.force
    ? await input.prisma.tenant.findMany({ select: { id: true }, orderBy: { id: 'asc' } })
    : await input.prisma.tenant.findMany({
        where: { id: { in: [...enabled].map((id) => BigInt(id)) } },
        select: { id: true },
        orderBy: { id: 'asc' },
      });
  if (tenants.length === 0) {
    return { tenants: 0, files: 0, rows: 0, skipped: 0, failed: 0, errors: [] };
  }

  const source = merimenSourceFromEnv({
    source: input.env.MERIMEN_SOURCE,
    localRoot: input.env.MERIMEN_LOCAL_ROOT,
    repositoryRoot: input.repositoryRoot,
    sftp: {
      host: input.env.MERIMEN_SFTP_HOST,
      port: input.env.MERIMEN_SFTP_PORT,
      username: input.env.MERIMEN_SFTP_USERNAME,
      password: input.env.MERIMEN_SFTP_PASSWORD,
      incoming: input.env.MERIMEN_SFTP_INCOMING_DIR,
      temp: input.env.MERIMEN_SFTP_TEMP_DIR,
      processed: input.env.MERIMEN_SFTP_PROCESSED_DIR,
      error: input.env.MERIMEN_SFTP_ERROR_DIR,
    },
  });

  const run = await input.prisma.jobRun.create({ data: { job_code: MERIMEN_JOB } });
  const totals = { tenants: tenants.length, files: 0, rows: 0, skipped: 0, failed: 0, errors: [] as string[] };
  try {
    const work = async (): Promise<void> => {
      for (const tenant of tenants) {
        const result = await ingestMerimenFiles({
          prisma: input.prisma,
          storage: input.storage,
          source,
          tenantId: tenant.id,
          logger: input.logger,
          maxFileBytes: input.env.MERIMEN_MAX_FILE_BYTES,
          ...(input.now ? { now: input.now } : {}),
        });
        totals.files += result.files;
        totals.rows += result.rows;
        totals.skipped += result.skipped;
        totals.failed += result.failed;
        totals.errors.push(...result.errors);
      }
    };

    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        work(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Merimen ingest timed out')), TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }

    await input.prisma.jobRun.update({
      where: { id: run.id },
      data: {
        status: totals.failed > 0 ? 'FAILED' : 'OK',
        finished_at: new Date(),
        stats: totals,
        ...(totals.errors.length > 0 ? { error: totals.errors.join('\n').slice(0, 4000) } : {}),
      },
    });
    input.logger.info(totals, 'Merimen ingest complete');
    return totals;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Merimen ingest failed';
    await input.prisma.jobRun.update({
      where: { id: run.id },
      data: { status: 'FAILED', finished_at: new Date(), stats: totals, error: message.slice(0, 4000) },
    });
    throw error;
  } finally {
    await source.close();
  }
}

/**
 * Daily retention for the CSV folders, the raw copies and decided integration rows. It uses the same source factory as
 * ingest, so a local development run never opens an SFTP connection.
 */
export async function runMerimenHousekeepingJobOnce(input: {
  prisma: PrismaClient;
  storage: DocumentStorage;
  env: MerimenJobEnv;
  logger: Logger;
  repositoryRoot: string;
  dryRun: boolean;
  now?: Date;
}): Promise<{ tenants: number; processed: number; error: number; temp: number; raw: number; rows: number }> {
  const tenants = await input.prisma.tenant.findMany({ select: { id: true }, orderBy: { id: 'asc' } });
  const totals = { tenants: tenants.length, processed: 0, error: 0, temp: 0, raw: 0, rows: 0 };
  if (tenants.length === 0) return totals;

  const source = merimenSourceFromEnv({
    source: input.env.MERIMEN_SOURCE,
    localRoot: input.env.MERIMEN_LOCAL_ROOT,
    repositoryRoot: input.repositoryRoot,
    sftp: {
      host: input.env.MERIMEN_SFTP_HOST,
      port: input.env.MERIMEN_SFTP_PORT,
      username: input.env.MERIMEN_SFTP_USERNAME,
      password: input.env.MERIMEN_SFTP_PASSWORD,
      incoming: input.env.MERIMEN_SFTP_INCOMING_DIR,
      temp: input.env.MERIMEN_SFTP_TEMP_DIR,
      processed: input.env.MERIMEN_SFTP_PROCESSED_DIR,
      error: input.env.MERIMEN_SFTP_ERROR_DIR,
    },
  });

  const run = await input.prisma.jobRun.create({ data: { job_code: MERIMEN_HOUSEKEEPING_JOB } });
  try {
    for (const tenant of tenants) {
      const retention = await loadMerimenRetention(input.prisma, tenant.id);
      const result = await runMerimenHousekeeping({
        prisma: input.prisma,
        storage: input.storage,
        source,
        tenantId: tenant.id,
        dryRun: input.dryRun,
        retention,
        ...(input.now ? { now: input.now } : {}),
      });
      totals.processed += result.processed;
      totals.error += result.error;
      totals.temp += result.temp;
      totals.raw += result.raw;
      totals.rows += result.rows;
    }
    await input.prisma.jobRun.update({
      where: { id: run.id },
      data: { status: 'OK', finished_at: new Date(), stats: totals },
    });
    input.logger.info(totals, 'Merimen housekeeping complete');
    return totals;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Merimen housekeeping failed';
    await input.prisma.jobRun.update({
      where: { id: run.id },
      data: { status: 'FAILED', finished_at: new Date(), stats: totals, error: message.slice(0, 4000) },
    });
    throw error;
  } finally {
    await source.close();
  }
}

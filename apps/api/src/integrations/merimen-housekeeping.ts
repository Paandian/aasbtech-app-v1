import type { PrismaClient } from '../generated/prisma/client.js';
import type { DocumentStorage } from '../storage/storage.js';

export const MERIMEN_HOUSEKEEPING_JOB = 'merimen.housekeeping';

export type MerimenRetention = {
  processed_days: number;
  error_days: number;
  raw_days: number;
  row_days: number;
};

export type MerimenHousekeepingStatus = {
  retention: MerimenRetention;
  folder_files: { processed: number; error: number; temp: number };
  raw_files: number;
  raw_bytes: number;
  terminal_rows: number;
  eligible: { processed: number; error: number; temp: number; raw: number; rows: number };
  last_run_at: string | null;
};

export type MerimenHousekeepingResult = {
  dry_run: boolean;
  processed: number;
  error: number;
  temp: number;
  raw: number;
  rows: number;
};

export const DEFAULT_RETENTION: MerimenRetention = {
  processed_days: 90,
  error_days: 180,
  raw_days: 365,
  row_days: 365,
};

const TERMINAL_STATUSES = ['APPROVED', 'REJECTED', 'ERROR'] as const;

function dayNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : fallback;
}

export async function loadMerimenRetention(prisma: PrismaClient, tenantId: bigint): Promise<MerimenRetention> {
  const rows = await prisma.setting.findMany({
    where: {
      tenant_id: tenantId,
      key: {
        in: [
          'jobs.merimen.processed_days',
          'jobs.merimen.error_days',
          'jobs.merimen.raw_days',
          'jobs.merimen.row_days',
        ],
      },
    },
    select: { key: true, value: true },
  });
  const values = new Map(rows.map((row) => [row.key, row.value]));
  return {
    processed_days: dayNumber(values.get('jobs.merimen.processed_days'), DEFAULT_RETENTION.processed_days),
    error_days: dayNumber(values.get('jobs.merimen.error_days'), DEFAULT_RETENTION.error_days),
    raw_days: dayNumber(values.get('jobs.merimen.raw_days'), DEFAULT_RETENTION.raw_days),
    row_days: dayNumber(values.get('jobs.merimen.row_days'), DEFAULT_RETENTION.row_days),
  };
}

function cutoff(now: Date, days: number): Date {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

function isOlder(file: { modifiedAt: Date }, before: Date): boolean {
  return file.modifiedAt.getTime() < before.getTime();
}

export async function merimenHousekeepingStatus(input: {
  prisma: PrismaClient;
  storage: DocumentStorage;
  source: {
    list(directory: 'processed' | 'error' | 'temp'): Promise<Array<{ name: string; size: number; modifiedAt: Date }>>;
  };
  tenantId: bigint;
  now?: Date;
}): Promise<MerimenHousekeepingStatus> {
  const now = input.now ?? new Date();
  const retention = await loadMerimenRetention(input.prisma, input.tenantId);
  const [processed, error, temp, raw] = await Promise.all([
    input.source.list('processed'),
    input.source.list('error'),
    input.source.list('temp'),
    input.storage.list?.(`merimen/${String(input.tenantId)}/`) ?? Promise.resolve([]),
  ]);

  const rowCutoff = cutoff(now, retention.row_days);
  const terminalRows = await input.prisma.integrationRow.findMany({
    where: {
      batch: { tenant_id: input.tenantId },
      status: { in: [...TERMINAL_STATUSES] },
    },
    select: { id: true, processed_at: true, batch: { select: { received_at: true } } },
  });
  const eligibleRows = terminalRows.filter((row) => (row.processed_at ?? row.batch.received_at) < rowCutoff);

  const lastRun = await input.prisma.jobRun.findFirst({
    where: { job_code: MERIMEN_HOUSEKEEPING_JOB },
    orderBy: { started_at: 'desc' },
    select: { finished_at: true, started_at: true },
  });

  return {
    retention,
    folder_files: { processed: processed.length, error: error.length, temp: temp.length },
    raw_files: raw.length,
    raw_bytes: raw.reduce((total, file) => total + file.size, 0),
    terminal_rows: terminalRows.length,
    eligible: {
      processed: processed.filter((file) => isOlder(file, cutoff(now, retention.processed_days))).length,
      error: error.filter((file) => isOlder(file, cutoff(now, retention.error_days))).length,
      temp: temp.filter((file) => isOlder(file, cutoff(now, retention.processed_days))).length,
      raw: raw.filter((file) => file.modifiedAt < cutoff(now, retention.raw_days)).length,
      rows: eligibleRows.length,
    },
    last_run_at: (lastRun?.finished_at ?? lastRun?.started_at)?.toISOString() ?? null,
  };
}

/**
 * Removes only files and decided rows that are past their retention. A dry run reports the same counts and writes
 * nothing, so the owner can preview the first production run.
 */
export async function runMerimenHousekeeping(input: {
  prisma: PrismaClient;
  storage: DocumentStorage;
  source: {
    list(directory: 'processed' | 'error' | 'temp'): Promise<Array<{ name: string; size: number; modifiedAt: Date }>>;
    remove(name: string, directory: 'processed' | 'error' | 'temp'): Promise<void>;
  };
  tenantId: bigint;
  dryRun: boolean;
  retention?: MerimenRetention;
  now?: Date;
}): Promise<MerimenHousekeepingResult> {
  const now = input.now ?? new Date();
  const retention = input.retention ?? (await loadMerimenRetention(input.prisma, input.tenantId));
  const result: MerimenHousekeepingResult = {
    dry_run: input.dryRun,
    processed: 0,
    error: 0,
    temp: 0,
    raw: 0,
    rows: 0,
  };

  const folders: Array<{ dir: 'processed' | 'error' | 'temp'; days: number }> = [
    { dir: 'processed', days: retention.processed_days },
    { dir: 'error', days: retention.error_days },
    { dir: 'temp', days: retention.processed_days },
  ];

  for (const folder of folders) {
    const before = cutoff(now, folder.days);
    const files = await input.source.list(folder.dir);
    const stale = files.filter((file) => isOlder(file, before));
    result[folder.dir] = stale.length;
    if (input.dryRun) continue;
    for (const file of stale) {
      try {
        await input.source.remove(file.name, folder.dir);
      } catch {
        // A file that vanishes between list and delete is already in the desired state.
      }
    }
  }

  const rawFiles = (await input.storage.list?.(`merimen/${String(input.tenantId)}/`)) ?? [];
  const rawBefore = cutoff(now, retention.raw_days);
  const staleRaw = rawFiles.filter((file) => file.modifiedAt < rawBefore);
  result.raw = staleRaw.length;
  if (!input.dryRun) {
    for (const file of staleRaw) {
      try {
        await input.storage.delete(file.key);
      } catch {
        // Same as the folder case: an already-missing object is fine.
      }
    }
  }

  const rowBefore = cutoff(now, retention.row_days);
  const staleRows = await input.prisma.integrationRow.findMany({
    where: {
      batch: { tenant_id: input.tenantId },
      status: { in: [...TERMINAL_STATUSES] },
      OR: [{ processed_at: { lt: rowBefore } }, { processed_at: null, batch: { received_at: { lt: rowBefore } } }],
    },
    select: { id: true },
  });
  result.rows = staleRows.length;
  if (!input.dryRun && staleRows.length > 0) {
    await input.prisma.integrationRow.deleteMany({ where: { id: { in: staleRows.map((row) => row.id) } } });
  }

  return result;
}

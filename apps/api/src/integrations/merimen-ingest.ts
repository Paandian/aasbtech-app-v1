import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import { merimenDedupeKey, parseMerimenCsv } from './merimen-parser.js';
import {
  createLocalMerimenSource as createLocalSource,
  createSftpMerimenSource as createSftpSource,
} from './merimen-source.js';

import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type { DocumentStorage } from '../storage/storage.js';
import type { MerimenRow } from './merimen-parser.js';
import type { MerimenSource } from './merimen-source.js';
import type { Logger } from 'pino';

export type MerimenIngestResult = {
  files: number;
  rows: number;
  skipped: number;
  failed: number;
  batches: number;
  processed: string[];
  errors: string[];
};

function stamp(value: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}${get('month')}${get('day')}_${get('hour')}${get('minute')}`;
}

function payload(row: MerimenRow): Record<string, unknown> {
  return {
    claim_action: row.claimAction,
    merimen_case_id: row.merimenCaseId,
    claim_type: row.claimType,
    insurance_claim_no: row.insuranceClaimNo,
    insured_name: row.insuredName,
    insured_id_no: row.insuredIdNo,
    insured_tel: row.insuredTel,
    insured_veh_reg_no: row.insuredVehRegNo,
    date_of_loss: row.dateOfLoss,
    time_of_loss: row.timeOfLoss,
    policy_cover_note_no: row.policyCoverNoteNo,
    repairer_name: row.repairerName,
    handling_insurer: row.handlingInsurer,
    claimant_insurer: row.claimantInsurer,
    assignment_date: row.assignmentDate,
    cancellation_date: row.cancellationDate,
    editing_date: row.editingDate,
    adj_asg_remarks: row.adjAsgRemarks,
    place_of_loss: row.placeOfLoss,
    place_of_loss_postcode: row.placeOfLossPostcode,
    recommended_reserve: row.recommendedReserve,
    adj_provi_fee: row.adjProviFee,
    police_report_date: row.policeReportDate,
    police_report_time: row.policeReportTime,
  };
}

async function matchingCasefiles(
  prisma: PrismaClient,
  tenantId: bigint,
  rows: readonly MerimenRow[],
): Promise<Map<string, bigint>> {
  const claimNos = [...new Set(rows.map((row) => row.insuranceClaimNo.trim()).filter(Boolean))];
  if (claimNos.length === 0) return new Map();
  const matches = await prisma.casefile.findMany({
    where: {
      tenant_id: tenantId,
      deleted_at: null,
      claim_no: { in: claimNos },
    },
    select: { id: true, claim_no: true },
  });
  const unique = new Map<string, bigint | null>();
  for (const match of matches) {
    const key = match.claim_no?.trim() ?? '';
    if (!key) continue;
    unique.set(key, unique.has(key) ? null : match.id);
  }
  const result = new Map<string, bigint>();
  for (const [key, id] of unique) if (id !== null) result.set(key, id);
  return result;
}

/**
 * Processes every CSV in the incoming folder. The V3 file moves are preserved: incoming → temp → processed/error.
 * A validation error rejects the whole file before any row is inserted, matching V3.
 */
export async function ingestMerimenFiles(input: {
  prisma: PrismaClient;
  storage: DocumentStorage;
  source: MerimenSource;
  tenantId: bigint;
  logger: Logger;
  maxFileBytes: number;
  now?: Date;
}): Promise<MerimenIngestResult> {
  const result: MerimenIngestResult = {
    files: 0,
    rows: 0,
    skipped: 0,
    failed: 0,
    batches: 0,
    processed: [],
    errors: [],
  };
  const files = await input.source.list();

  for (const file of files) {
    result.files += 1;
    const time = stamp(input.now ?? new Date());
    let tempName: string | null = null;
    try {
      if (file.size > input.maxFileBytes) {
        throw new Error(`File is larger than the ${String(input.maxFileBytes)} byte limit`);
      }

      const bytes = await input.source.read(file.name);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const storageKey = `merimen/${String(input.tenantId)}/${sha256}-${randomUUID()}.csv`;
      await input.storage.write(storageKey, bytes);

      tempName = await input.source.move(file.name, 'incoming', 'temp', `${time}.csv`);
      const parsed = parseMerimenCsv(bytes);

      if (parsed.errors.length > 0) {
        const error = parsed.errors.join('\n');
        await input.prisma.integrationBatch.create({
          data: {
            tenant_id: input.tenantId,
            source: 'MERIMEN',
            file_name: file.name,
            storage_key: storageKey,
            sha256,
            row_count: 0,
            skipped_count: 0,
            status: 'FAILED',
            error,
          },
        });
        result.batches += 1;
        result.failed += 1;
        const errorName = await input.source.move(
          tempName,
          'temp',
          'error',
          `ERROR_${time}_${file.name.replace(/\.csv$/i, '')}.csv`,
        );
        result.errors.push(`${file.name} → ${errorName}: ${error}`);
        tempName = null;
        continue;
      }

      const seen = new Set<string>();
      const rows: MerimenRow[] = [];
      let skipped = 0;
      for (const row of parsed.rows) {
        const key = merimenDedupeKey(input.tenantId, row);
        if (seen.has(key)) {
          skipped += 1;
          continue;
        }
        seen.add(key);
        rows.push(row);
      }

      const existing = await input.prisma.integrationRow.findMany({
        where: { dedupe_key: { in: [...seen] } },
        select: { dedupe_key: true },
      });
      const existingKeys = new Set(existing.flatMap((row) => (row.dedupe_key === null ? [] : [row.dedupe_key])));
      const fresh = rows.filter((row) => !existingKeys.has(merimenDedupeKey(input.tenantId, row)));
      skipped += rows.length - fresh.length;

      const matches = await matchingCasefiles(input.prisma, input.tenantId, fresh);
      const batch = await input.prisma.integrationBatch.create({
        data: {
          tenant_id: input.tenantId,
          source: 'MERIMEN',
          file_name: file.name,
          storage_key: storageKey,
          sha256,
          row_count: fresh.length,
          skipped_count: skipped,
          status: 'PARSED',
          rows: {
            create: fresh.map((row) => {
              const key = merimenDedupeKey(input.tenantId, row);
              return {
                external_case_id: row.merimenCaseId,
                claim_no: row.insuranceClaimNo || row.merimenCaseId,
                claim_action: row.claimAction,
                dedupe_key: key,
                matched_casefile_id: matches.get(row.insuranceClaimNo.trim()) ?? null,
                payload: payload(row) as Prisma.InputJsonValue,
              };
            }),
          },
        },
      });

      result.batches += 1;
      result.rows += batch.row_count;
      result.skipped += skipped;
      const processedName = await input.source.move(tempName, 'temp', 'processed', `PROCESSED_${time}.csv`);
      tempName = null;
      result.processed.push(`${file.name} → ${processedName}`);
      input.logger.info(
        { file: file.name, rows: batch.row_count, skipped, batch_id: String(batch.id) },
        'Merimen file ingested',
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Merimen file failed';
      result.failed += 1;
      result.errors.push(`${file.name}: ${message}`);
      input.logger.error({ err: error, file: file.name }, 'Merimen file failed');
      if (tempName !== null) {
        try {
          await input.source.move(tempName, 'temp', 'error', `ERROR_${time}_${file.name.replace(/\.csv$/i, '')}.csv`);
        } catch (moveError) {
          input.logger.error({ err: moveError, file: file.name }, 'Merimen error-file move failed');
        }
      }
    }
  }

  return result;
}

/** Resolve the configured source; the worker supplies the environment and repository root. */
export function merimenSourceFromEnv(input: {
  source: 'local' | 'sftp';
  localRoot: string;
  repositoryRoot: string;
  sftp: {
    host: string | undefined;
    port: number;
    username: string | undefined;
    password: string | undefined;
    incoming: string;
    temp: string;
    processed: string;
    error: string;
  };
}): MerimenSource {
  if (input.source === 'local') {
    return createLocalSource({
      root: resolve(input.repositoryRoot, input.localRoot),
      incoming: 'incoming/cases',
      temp: 'temp',
      processed: 'processed/cases',
      error: 'error/cases',
    });
  }
  if (!input.sftp.host || !input.sftp.username || !input.sftp.password) {
    throw new Error('MERIMEN_SFTP_HOST, MERIMEN_SFTP_USERNAME and MERIMEN_SFTP_PASSWORD are required for SFTP mode');
  }
  return createSftpSource({
    host: input.sftp.host,
    port: input.sftp.port,
    username: input.sftp.username,
    password: input.sftp.password,
    incoming: input.sftp.incoming,
    temp: input.sftp.temp,
    processed: input.sftp.processed,
    error: input.sftp.error,
  });
}

export { stamp as merimenStamp };

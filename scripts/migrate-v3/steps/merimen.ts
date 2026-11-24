import { createHash } from 'node:crypto';

import { addIssue, qualified } from '../db.js';

import type { EtlConfig } from '../config.js';
import type { EtlConnection } from '../db.js';

type MerimenRow = {
  id: number | bigint;
  claim_action: string | null;
  merimen_case_id: string;
  claim_type: string | null;
  insurance_claim_no: string;
  insured_name: string | null;
  insured_id_no: string | null;
  insured_tel: string | null;
  insured_veh_reg_no: string | null;
  date_of_loss: string | null;
  time_of_loss: string | null;
  policy_cover_note_no: string | null;
  repairer_name: string | null;
  handling_insurer: string | null;
  claimant_insurer: string | null;
  assignment_date: string | null;
  cancellation_date: string | null;
  editing_date: string | null;
  adj_asg_remarks: string | null;
  place_of_loss_postcode: string | null;
  recommended_reserve: string | null;
  adj_provi_fee: string | null;
  police_report_date: string | null;
  police_report_time: string | null;
  status: string | null;
  is_processed: number | null;
  processing_attempts: number | null;
  created_at: string | null;
  updated_at: string | null;
};

/**
 * Step 7: the unprocessed Merimen queue.
 *
 * V3's SFTP file is gone, so a single synthetic batch represents the backlog. `created_at` is a TIMESTAMP and the
 * restored `v3_raw` session is UTC, so it is already an instant and is not converted again. Duplicate (case, claim)
 * pairs are refetches; the newest row is kept and the rest are recorded as deduped, because V4 allows one pending row
 * per pair.
 */
export async function loadMerimen(connection: EtlConnection, config: EtlConfig, tenantId: number): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);

  const rows = (await connection.query<MerimenRow[]>(
    `SELECT id, claim_action, merimen_case_id, claim_type, insurance_claim_no, insured_name, insured_id_no,
            insured_tel, insured_veh_reg_no, date_of_loss, time_of_loss, policy_cover_note_no, repairer_name,
            handling_insurer, claimant_insurer, assignment_date, cancellation_date, editing_date, adj_asg_remarks,
            place_of_loss_postcode, recommended_reserve, adj_provi_fee, police_report_date, police_report_time,
            status, is_processed, processing_attempts, created_at, updated_at
     FROM ${source('merimen_data')}
     ORDER BY id`,
  )) as MerimenRow[];

  const keep = new Map<string, MerimenRow>();
  const dropped: MerimenRow[] = [];
  for (const row of rows) {
    const key = `${row.merimen_case_id}\u0000${row.insurance_claim_no}`;
    const existing = keep.get(key);
    if (existing === undefined) {
      keep.set(key, row);
    } else {
      dropped.push(existing);
      keep.set(key, row);
    }
  }

  const kept = [...keep.values()].sort((left, right) => Number(BigInt(left.id) - BigInt(right.id)));
  const payloads = kept.map((row) => ({ ...row, v3_created_at_utc: row.created_at }));
  const sha256 = createHash('sha256').update(JSON.stringify(payloads)).digest('hex');
  const receivedAt = kept[0]?.created_at ?? new Date();

  const result = (await connection.query(
    `INSERT INTO ${target('integration_batch')} (
       tenant_id, source, file_name, storage_key, sha256, received_at, row_count, status, error
     ) VALUES (?, 'MERIMEN', ?, ?, ?, ?, ?, 'PARSED', NULL)`,
    [
      tenantId,
      'v3-merimen-backlog',
      'migration/merimen/v3-backlog',
      sha256,
      receivedAt,
      kept.length,
    ],
  )) as { insertId: number | bigint };
  const batchId = BigInt(result.insertId);

  await connection.batch(
    `INSERT INTO ${target('integration_row')} (
       batch_id, external_case_id, claim_no, payload, status, error, processed_at, casefile_id
     ) VALUES (?, ?, ?, ?, 'PENDING', NULL, NULL, NULL)`,
    kept.map((row) => [batchId, row.merimen_case_id, row.insurance_claim_no, JSON.stringify(row)]),
  );

  for (const row of dropped) {
    await addIssue(connection, target, {
      sourceTable: 'merimen_data',
      sourceId: String(row.id),
      code: 'DUPLICATE',
      detail: `Refetch of ${row.merimen_case_id}/${row.insurance_claim_no}; a newer row is in the pending queue.`,
      decision: 'DEDUPED',
    });
  }

  console.log(`merimen rows loaded: ${String(kept.length)} kept, ${String(dropped.length)} duplicate refetches dropped`);
}

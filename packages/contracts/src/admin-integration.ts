import { z } from 'zod';

import { BusinessDateSchema, IdSchema, IsoDateTimeSchema, PageMetaSchema } from './common.js';

/**
 * ADM-5 integrations. The read side is `integration.view`; approve/reject needs `integration.approve`. The reviewer
 * decision of 2026-12-01 grants both to admin, super administrator, manager and clerk; branch roles stay out so a
 * branch cannot review the feed.
 *
 * The row payload is returned only in the detail call and is redacted before it leaves the server. `review_comment` is
 * the reviewer's note; `error` remains the parser/technical failure.
 */

export const AdminIntegrationBatchStatusSchema = z.enum(['RECEIVED', 'PARSED', 'PARTIAL', 'FAILED']);
export type AdminIntegrationBatchStatus = z.infer<typeof AdminIntegrationBatchStatusSchema>;

export const AdminIntegrationBatchSchema = z.object({
  id: IdSchema,
  source: z.string(),
  file_name: z.string(),
  received_at: IsoDateTimeSchema,
  row_count: z.number().int().min(0),
  skipped_count: z.number().int().min(0),
  status: AdminIntegrationBatchStatusSchema,
  error: z.string().nullable(),
});

export type AdminIntegrationBatch = z.infer<typeof AdminIntegrationBatchSchema>;

export const AdminIntegrationBatchListQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(25),
});

export type AdminIntegrationBatchListQuery = z.infer<typeof AdminIntegrationBatchListQuerySchema>;

export const AdminIntegrationBatchPageSchema = z.object({
  data: z.array(AdminIntegrationBatchSchema),
  meta: PageMetaSchema,
});

export type AdminIntegrationBatchPage = z.infer<typeof AdminIntegrationBatchPageSchema>;

export const AdminIntegrationRowStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'ERROR']);
export type AdminIntegrationRowStatus = z.infer<typeof AdminIntegrationRowStatusSchema>;

export const AdminIntegrationSummarySchema = z.object({
  pending: z.number().int().min(0),
  approved: z.number().int().min(0),
  rejected: z.number().int().min(0),
  error: z.number().int().min(0),
  duplicate: z.number().int().min(0),
});

export type AdminIntegrationSummary = z.infer<typeof AdminIntegrationSummarySchema>;

const RowBase = {
  id: IdSchema,
  batch_id: IdSchema,
  batch_file_name: z.string(),
  batch_source: z.string(),
  external_case_id: z.string(),
  claim_no: z.string(),
  claim_action: z.string(),
  status: AdminIntegrationRowStatusSchema,
  error: z.string().nullable(),
  review_comment: z.string().nullable(),
  reviewed_by: IdSchema.nullable(),
  reviewer_name: z.string().nullable(),
  processed_at: IsoDateTimeSchema.nullable(),
  casefile_id: IdSchema.nullable(),
  casefile_reference: z.string().nullable(),
  matched_casefile_id: IdSchema.nullable(),
  /** True when an existing casefile already carries this claim number; the row is a candidate duplicate. */
  duplicate: z.boolean(),
  batch_received_at: IsoDateTimeSchema,
};

export const AdminIntegrationRowSchema = z.object(RowBase);
export type AdminIntegrationRow = z.infer<typeof AdminIntegrationRowSchema>;

export const AdminIntegrationRowDetailSchema = z.object({
  ...RowBase,
  /** Sensitive fields are replaced before the response is serialised. */
  payload: z.unknown(),
});

export type AdminIntegrationRowDetail = z.infer<typeof AdminIntegrationRowDetailSchema>;

export const AdminIntegrationRowListQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(25),
  batch_id: z.coerce.number().int().positive().optional(),
  status: AdminIntegrationRowStatusSchema.optional(),
  q: z.string().trim().min(1).max(120).optional(),
  /** Only rows whose claim number already matches a casefile. */
  duplicates_only: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});

export type AdminIntegrationRowListQuery = z.infer<typeof AdminIntegrationRowListQuerySchema>;

export const AdminIntegrationRowPageSchema = z.object({
  data: z.array(AdminIntegrationRowSchema),
  meta: PageMetaSchema,
  summary: AdminIntegrationSummarySchema,
});

export type AdminIntegrationRowPage = z.infer<typeof AdminIntegrationRowPageSchema>;

export const AdminIntegrationApproveSchema = z.strictObject({
  comment: z.string().trim().max(500).optional(),
  /** Required when the row does not already match an existing casefile. */
  department_id: IdSchema.optional(),
  insurer_id: IdSchema.optional(),
  file_classification_id: IdSchema.nullable().optional(),
  branch_id: IdSchema.nullable().optional(),
  handler_id: IdSchema.nullable().optional(),
  state_id: IdSchema.nullable().optional(),
  place_of_loss: z.string().trim().max(255).optional(),
  assignment_date: BusinessDateSchema.optional(),
});

export type AdminIntegrationApprove = z.infer<typeof AdminIntegrationApproveSchema>;

export const AdminIntegrationRejectSchema = z.strictObject({
  comment: z.string().trim().min(1).max(500),
});

export type AdminIntegrationReject = z.infer<typeof AdminIntegrationRejectSchema>;

/** Bulk decisions for the review queue; re-sent Merimen files often leave several redundant rows. */
export const AdminIntegrationBulkIdsSchema = z.strictObject({
  ids: z.array(IdSchema).min(1).max(200),
});

export const AdminIntegrationBulkRejectSchema = AdminIntegrationBulkIdsSchema.extend({
  comment: z.string().trim().min(1).max(500),
});

export type AdminIntegrationBulkReject = z.infer<typeof AdminIntegrationBulkRejectSchema>;

export type AdminIntegrationBulkDelete = z.infer<typeof AdminIntegrationBulkIdsSchema>;

export const AdminIntegrationBulkResultSchema = z.object({
  updated: z.number().int().min(0),
  skipped: z.number().int().min(0),
});

export type AdminIntegrationBulkResult = z.infer<typeof AdminIntegrationBulkResultSchema>;

/* Housekeeping ------------------------------------------------------------------------------------------------ */

export const AdminIntegrationRetentionSchema = z.object({
  processed_days: z.number().int().min(0),
  error_days: z.number().int().min(0),
  raw_days: z.number().int().min(0),
  row_days: z.number().int().min(0),
});

export type AdminIntegrationRetention = z.infer<typeof AdminIntegrationRetentionSchema>;

export const AdminIntegrationHousekeepingSchema = z.object({
  retention: AdminIntegrationRetentionSchema,
  folder_files: z.object({
    processed: z.number().int().min(0),
    error: z.number().int().min(0),
    temp: z.number().int().min(0),
  }),
  raw_files: z.number().int().min(0),
  raw_bytes: z.number().int().min(0),
  terminal_rows: z.number().int().min(0),
  eligible: z.object({
    processed: z.number().int().min(0),
    error: z.number().int().min(0),
    temp: z.number().int().min(0),
    raw: z.number().int().min(0),
    rows: z.number().int().min(0),
  }),
  last_run_at: IsoDateTimeSchema.nullable(),
});

export type AdminIntegrationHousekeeping = z.infer<typeof AdminIntegrationHousekeepingSchema>;

export const AdminIntegrationHousekeepingRunSchema = z.strictObject({
  dry_run: z.boolean().default(false),
});

export type AdminIntegrationHousekeepingRun = z.infer<typeof AdminIntegrationHousekeepingRunSchema>;

export const AdminIntegrationHousekeepingRunResultSchema = z.object({
  dry_run: z.boolean(),
  processed: z.number().int().min(0),
  error: z.number().int().min(0),
  temp: z.number().int().min(0),
  raw: z.number().int().min(0),
  rows: z.number().int().min(0),
});

export type AdminIntegrationHousekeepingRunResult = z.infer<typeof AdminIntegrationHousekeepingRunResultSchema>;

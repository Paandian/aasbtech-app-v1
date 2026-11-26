import { z } from 'zod';

import { IdSchema, IsoDateTimeSchema, PageMetaSchema } from './common.js';

/**
 * ADM-5 integrations. The read side is `integration.view`; approve/reject needs `integration.approve`. Only admin and
 * super administrator retain those permissions after D7; the V3 Merimen access for clerks/managers is closed.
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
});

export type AdminIntegrationSummary = z.infer<typeof AdminIntegrationSummarySchema>;

const RowBase = {
  id: IdSchema,
  batch_id: IdSchema,
  batch_file_name: z.string(),
  batch_source: z.string(),
  external_case_id: z.string(),
  claim_no: z.string(),
  status: AdminIntegrationRowStatusSchema,
  error: z.string().nullable(),
  review_comment: z.string().nullable(),
  reviewed_by: IdSchema.nullable(),
  reviewer_name: z.string().nullable(),
  processed_at: IsoDateTimeSchema.nullable(),
  casefile_id: IdSchema.nullable(),
  casefile_reference: z.string().nullable(),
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
});

export type AdminIntegrationApprove = z.infer<typeof AdminIntegrationApproveSchema>;

export const AdminIntegrationRejectSchema = z.strictObject({
  comment: z.string().trim().min(1).max(500),
});

export type AdminIntegrationReject = z.infer<typeof AdminIntegrationRejectSchema>;

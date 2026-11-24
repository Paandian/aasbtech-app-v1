import { z } from 'zod';

import { IdSchema, IsoDateTimeSchema } from './common.js';

/**
 * First slice of the claims contract — the group list and the receipt endpoint. Line-level DTOs land with P5-08
 * (`03-functional-spec/11-claims-v3.md`), where the Section A/B/C projection is built.
 */
export const CLAIM_GROUP_STATUSES = [
  'PRE-DRAFT',
  'DRAFT',
  'MANAGER_REVIEW',
  'MANAGER_APPROVED',
  'QUERIED',
  'REJECTED',
  'PAYROLL_CLERK_REVIEW',
  'PAYROLL_CLERK_APPROVED',
  'PAYROLL_MANAGER_REVIEW',
  'PAID',
  'PENDING',
] as const;
export type ClaimGroupStatus = (typeof CLAIM_GROUP_STATUSES)[number];
export const ClaimGroupStatusSchema = z.enum(CLAIM_GROUP_STATUSES);

export const CLAIM_SECTIONS = ['A', 'B', 'C'] as const;
export type ClaimSection = (typeof CLAIM_SECTIONS)[number];
export const ClaimSectionSchema = z.enum(CLAIM_SECTIONS);

export const CLAIM_LINE_SOURCES = ['CASEFILE', 'MANUAL', 'DYNAMIC'] as const;
export type ClaimLineSource = (typeof CLAIM_LINE_SOURCES)[number];
export const ClaimLineSourceSchema = z.enum(CLAIM_LINE_SOURCES);

/** `YYYY-MM` — the invoice month (dateFinal), confirmed by the owner. */
export const ClaimMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const ClaimGroupSummarySchema = z.object({
  id: IdSchema,
  adjuster_id: IdSchema,
  month: ClaimMonthSchema,
  status: ClaimGroupStatusSchema,
  branch_id: IdSchema.nullable(),
  paid_at: IsoDateTimeSchema.nullable(),
  paid_amount: z.string().nullable(),
  row_version: z.number().int().positive(),
});
export type ClaimGroupSummary = z.infer<typeof ClaimGroupSummarySchema>;

export const RecordReceiptRequestSchema = z.strictObject({
  receipt_no: z.string().min(1).max(60),
  amount: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, 'amount must be a decimal with at most 2 places'),
  paid_at: IsoDateTimeSchema,
  notes: z.string().max(2000).optional(),
});
export type RecordReceiptRequest = z.infer<typeof RecordReceiptRequestSchema>;

export const CancelReceiptRequestSchema = z.strictObject({
  cancel_reason: z.string().min(1).max(255),
});
export type CancelReceiptRequest = z.infer<typeof CancelReceiptRequestSchema>;

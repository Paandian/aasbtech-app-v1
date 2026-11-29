import { z } from 'zod';

import { IdSchema, IsoDateTimeSchema, PageMetaSchema } from './common.js';

/**
 * Monthly claims (P5-08). One group per adjuster per invoice month, with Sections A/B/C, notes, receipts and the
 * six-step approval chain. Section A is derived from invoiced casefiles while a group is a draft and frozen when it is
 * submitted; Sections B and C are manual. Every action is recorded in `claim_event`.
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
  'TRANSFERRED',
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
export type ClaimMonth = z.infer<typeof ClaimMonthSchema>;

/** A decimal travels as a string so no float ever touches money. */
export const ClaimMoneySchema = z.string().regex(/^-?\d{1,12}(\.\d{1,2})?$/, 'amount must have at most 2 decimals');
const ClaimInputMoneySchema = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, 'amount must be positive with at most 2 decimals');
const QueryIdSchema = z.coerce.number().int().positive();

export const ClaimLineSchema = z.object({
  id: IdSchema.nullable(),
  group_id: IdSchema,
  casefile_id: IdSchema.nullable(),
  /** Built server-side for Section A; null for manual lines. */
  casefile_reference: z.string().nullable(),
  section: ClaimSectionSchema,
  source: ClaimLineSourceSchema,
  line_type: z.string().nullable(),
  label: z.string().nullable(),
  rate: ClaimMoneySchema.nullable(),
  days: z.string().nullable(),
  amount: ClaimMoneySchema,
  invoice_no: z.string().nullable(),
  invoice_amount: ClaimMoneySchema.nullable(),
  adj_fees: ClaimMoneySchema.nullable(),
  place_of_loss: z.string().nullable(),
  /** Reference columns copied from the casefile for the report. */
  claim_type: z.string().nullable(),
  file_no: z.string().nullable(),
  vehicle_no: z.string().nullable(),
  insurer_name: z.string().nullable(),
  /** The eight V3 amount components; `amount` is their sum. */
  trav_mileage: ClaimMoneySchema,
  additional: ClaimMoneySchema,
  sd_stamps: ClaimMoneySchema,
  medical_report: ClaimMoneySchema,
  police_doc: ClaimMoneySchema,
  jpj_doc: ClaimMoneySchema,
  misc: ClaimMoneySchema,
  typing: ClaimMoneySchema,
  /** Shared/PENDING lineage. */
  original_group_id: IdSchema.nullable(),
  original_line_id: IdSchema.nullable(),
  moved_from_group_id: IdSchema.nullable(),
  moved_to_group_id: IdSchema.nullable(),
  edit_reason: z.string().nullable(),
});
export type ClaimLine = z.infer<typeof ClaimLineSchema>;

export const ClaimGroupSummarySchema = z.object({
  id: IdSchema,
  adjuster_id: IdSchema,
  adjuster_name: z.string(),
  month: ClaimMonthSchema,
  processing_month: ClaimMonthSchema,
  status: ClaimGroupStatusSchema,
  branch_id: IdSchema.nullable(),
  branch_name: z.string().nullable(),
  total_amount: ClaimMoneySchema,
  /** The Section A total; the RM 20,000 minimum is compared with this, not with B/C. */
  section_a_total: ClaimMoneySchema,
  line_count: z.number().int().min(0),
  activated_at: IsoDateTimeSchema.nullable(),
  submitted_at: IsoDateTimeSchema.nullable(),
  stage_due_at: IsoDateTimeSchema.nullable(),
  hold_until: IsoDateTimeSchema.nullable(),
  correction_open: z.boolean(),
  paid_at: IsoDateTimeSchema.nullable(),
  paid_amount: ClaimMoneySchema.nullable(),
  row_version: z.number().int().positive(),
  updated_at: IsoDateTimeSchema,
});
export type ClaimGroupSummary = z.infer<typeof ClaimGroupSummarySchema>;

export const ClaimNoteSchema = z.object({
  id: IdSchema,
  user_id: IdSchema,
  user_name: z.string(),
  body: z.string(),
  created_at: IsoDateTimeSchema,
});
export type ClaimNote = z.infer<typeof ClaimNoteSchema>;

export const ClaimReceiptSchema = z.object({
  id: IdSchema,
  receipt_no: z.string(),
  amount: ClaimMoneySchema,
  paid_at: IsoDateTimeSchema,
  paid_by: IdSchema,
  paid_by_name: z.string(),
  status: z.enum(['ACTIVE', 'CANCELLED']),
  cancelled_at: IsoDateTimeSchema.nullable(),
  cancel_reason: z.string().nullable(),
  notes: z.string().nullable(),
  created_at: IsoDateTimeSchema,
});
export type ClaimReceipt = z.infer<typeof ClaimReceiptSchema>;

export const ClaimEventSchema = z.object({
  id: IdSchema,
  event_code: z.string(),
  actor_user_id: IdSchema.nullable(),
  actor_name: z.string().nullable(),
  source: z.enum(['API', 'SYSTEM', 'MIGRATION']),
  payload: z.unknown().nullable(),
  occurred_at: IsoDateTimeSchema,
});
export type ClaimEvent = z.infer<typeof ClaimEventSchema>;

/** A targeted correction message, tied to the group and optionally to a Section B/C line. */
export const ClaimMessageSchema = z.object({
  id: IdSchema,
  from_user_id: IdSchema,
  from_user_name: z.string(),
  to_user_id: IdSchema,
  to_user_name: z.string(),
  section: z.enum(['B', 'C']).nullable(),
  line_id: IdSchema.nullable(),
  /** The line label or casefile reference, when the message points at a line. */
  line_label: z.string().nullable(),
  body: z.string(),
  created_at: IsoDateTimeSchema,
  read_at: IsoDateTimeSchema.nullable(),
});
export type ClaimMessage = z.infer<typeof ClaimMessageSchema>;

export const ClaimAttachmentKindSchema = z.enum(['CLAIM_DOC', 'PAYMENT_PROOF']);
export type ClaimAttachmentKind = z.infer<typeof ClaimAttachmentKindSchema>;

/** A claim document or payment proof; the bytes live in the shared document storage. */
export const ClaimAttachmentSchema = z.object({
  id: IdSchema,
  line_id: IdSchema.nullable(),
  kind: ClaimAttachmentKindSchema,
  category: z.string().nullable(),
  original_name: z.string(),
  mime_type: z.string().nullable(),
  size_bytes: z.number().int().min(0).nullable(),
  uploaded_by: IdSchema.nullable(),
  uploaded_by_name: z.string().nullable(),
  uploaded_at: IsoDateTimeSchema,
});
export type ClaimAttachment = z.infer<typeof ClaimAttachmentSchema>;

export const ClaimGroupDetailSchema = ClaimGroupSummarySchema.extend({
  carried_from_month: ClaimMonthSchema.nullable(),
  carried_forward_at: IsoDateTimeSchema.nullable(),
  returned_from: ClaimGroupStatusSchema.nullable(),
  return_reason: z.string().nullable(),
  legacy_approval: z.unknown().nullable(),
  minimum_amount: ClaimMoneySchema,
  below_minimum: z.boolean(),
  lines_a: z.array(ClaimLineSchema),
  lines_b: z.array(ClaimLineSchema),
  lines_c: z.array(ClaimLineSchema),
  notes: z.array(ClaimNoteSchema),
  receipts: z.array(ClaimReceiptSchema),
  messages: z.array(ClaimMessageSchema),
  attachments: z.array(ClaimAttachmentSchema),
  events: z.array(ClaimEventSchema),
});
export type ClaimGroupDetail = z.infer<typeof ClaimGroupDetailSchema>;

/** A compact adjuster picker for the claims filters and the create dialog. */
export const ClaimAdjusterRefSchema = z.object({
  id: IdSchema,
  name: z.string(),
});
export type ClaimAdjusterRef = z.infer<typeof ClaimAdjusterRefSchema>;

export const ClaimCountsSchema = z.object({
  total: z.number().int().min(0),
  active: z.number().int().min(0),
  current: z.number().int().min(0),
  draft: z.number().int().min(0),
  pending_manager: z.number().int().min(0),
  pending_payroll_clerk: z.number().int().min(0),
  pending_payroll_manager: z.number().int().min(0),
  queried: z.number().int().min(0),
  rejected: z.number().int().min(0),
  paid: z.number().int().min(0),
  pending: z.number().int().min(0),
  transferred: z.number().int().min(0),
  minimum_amount: ClaimMoneySchema,
  /** True when the super-admin has enabled the admin-only "Create missing group" action. */
  allow_manual_group: z.boolean(),
});
export type ClaimCounts = z.infer<typeof ClaimCountsSchema>;

export const ClaimBookkeepingQuerySchema = z.strictObject({
  view: z.enum(['all', 'paid', 'outstanding']).default('all'),
  month_from: ClaimMonthSchema.optional(),
  month_to: ClaimMonthSchema.optional(),
  adjuster_id: QueryIdSchema.optional(),
  branch_id: QueryIdSchema.optional(),
  search: z.string().trim().min(1).max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
});
export type ClaimBookkeepingQuery = z.infer<typeof ClaimBookkeepingQuerySchema>;

export const ClaimBookkeepingRowSchema = z.object({
  id: IdSchema,
  month: ClaimMonthSchema,
  adjuster_id: IdSchema,
  adjuster_name: z.string(),
  branch_id: IdSchema.nullable(),
  branch_name: z.string().nullable(),
  status: ClaimGroupStatusSchema,
  claim_total: ClaimMoneySchema,
  amount_payable: ClaimMoneySchema,
  paid_amount: ClaimMoneySchema,
  receipt_no: z.string().nullable(),
  paid_at: IsoDateTimeSchema.nullable(),
  payment_proof: z.boolean(),
});
export type ClaimBookkeepingRow = z.infer<typeof ClaimBookkeepingRowSchema>;

export const ClaimBookkeepingTotalsSchema = z.object({
  claim_total: ClaimMoneySchema,
  paid_total: ClaimMoneySchema,
  outstanding_total: ClaimMoneySchema,
});
export type ClaimBookkeepingTotals = z.infer<typeof ClaimBookkeepingTotalsSchema>;

export const ClaimBookkeepingSchema = z.object({
  data: z.array(ClaimBookkeepingRowSchema),
  totals: ClaimBookkeepingTotalsSchema,
  meta: PageMetaSchema,
});
export type ClaimBookkeeping = z.infer<typeof ClaimBookkeepingSchema>;

/** Section B/filter adjuster picker; branch narrows the list when supplied. */
export const ClaimAdjusterQuerySchema = z.strictObject({
  branch_id: QueryIdSchema.optional(),
});
export type ClaimAdjusterQuery = z.infer<typeof ClaimAdjusterQuerySchema>;

/** Super-admin retention action. `confirm` must be the literal word DELETE. */
export const ClaimHistoryPurgeSchema = z.strictObject({
  before: ClaimMonthSchema,
  confirm: z.literal('DELETE'),
});
export type ClaimHistoryPurge = z.infer<typeof ClaimHistoryPurgeSchema>;

export const ClaimHistoryPurgeResultSchema = z.object({
  before: ClaimMonthSchema,
  groups: z.number().int().min(0),
});
export type ClaimHistoryPurgeResult = z.infer<typeof ClaimHistoryPurgeResultSchema>;

export const ClaimListQuerySchema = z.strictObject({
  month: ClaimMonthSchema.optional(),
  view: z.enum(['all', 'active', 'current', 'pending', 'paid', 'rejected']).default('all'),
  status: z.union([ClaimGroupStatusSchema, z.array(ClaimGroupStatusSchema)]).optional(),
  adjuster_id: QueryIdSchema.optional(),
  branch_id: QueryIdSchema.optional(),
  search: z.string().trim().min(1).max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
});
export type ClaimListQuery = z.infer<typeof ClaimListQuerySchema>;

export const ClaimCreateSchema = z.strictObject({
  month: ClaimMonthSchema,
  /** Optional for an administrator creating a group for another adjuster; defaults to the caller. */
  adjuster_id: IdSchema.optional(),
});
export type ClaimCreate = z.infer<typeof ClaimCreateSchema>;

export const ClaimCreateResultSchema = z.object({
  id: IdSchema,
  adjuster_id: IdSchema,
  month: ClaimMonthSchema,
  status: ClaimGroupStatusSchema,
  row_version: z.number().int().positive(),
});
export type ClaimCreateResult = z.infer<typeof ClaimCreateResultSchema>;

export const ClaimTransitionRequestSchema = z.strictObject({
  status: ClaimGroupStatusSchema,
  expected_version: z.number().int().positive(),
  comment: z.string().trim().max(2000).optional(),
  /** Required when an administrator forces a transition with `claim.admin.override`. */
  reason: z.string().trim().max(2000).optional(),
  /** Required for `PAID`; becomes the group amount and the receipt amount. */
  paid_amount: ClaimInputMoneySchema.optional(),
});
export type ClaimTransitionRequest = z.infer<typeof ClaimTransitionRequestSchema>;

export const ClaimTransitionOptionSchema = z.object({
  status: ClaimGroupStatusSchema,
  label: z.string(),
  requires_comment: z.boolean(),
  requires_amount: z.boolean(),
  requires_reason: z.boolean(),
  tone: z.enum(['primary', 'success', 'warning', 'danger']),
});
export type ClaimTransitionOption = z.infer<typeof ClaimTransitionOptionSchema>;

/** A manual hold pauses the auto-forward jobs for one group. */
export const ClaimHoldRequestSchema = z.strictObject({
  until: IsoDateTimeSchema,
  reason: z.string().trim().min(1).max(500),
});
export type ClaimHoldRequest = z.infer<typeof ClaimHoldRequestSchema>;

export const ClaimHoldReleaseSchema = z.strictObject({
  reason: z.string().trim().max(500).optional(),
});
export type ClaimHoldRelease = z.infer<typeof ClaimHoldReleaseSchema>;

/** Move selected Section A/B lines from a PENDING group into this month's active draft. */
export const ClaimLineTransferRequestSchema = z.strictObject({
  line_ids: z.array(IdSchema).min(1).max(300),
  /** Omit to use the adjuster's active draft for the current processing month. */
  target_group_id: IdSchema.optional(),
  expected_version: z.number().int().positive(),
});
export type ClaimLineTransferRequest = z.infer<typeof ClaimLineTransferRequestSchema>;

export const ClaimLineTransferResultSchema = z.object({
  source_group_id: IdSchema,
  target_group_id: IdSchema,
  moved: z.number().int().min(0),
  source_status: ClaimGroupStatusSchema,
  source_row_version: z.number().int().positive(),
  target_row_version: z.number().int().positive(),
});
export type ClaimLineTransferResult = z.infer<typeof ClaimLineTransferResultSchema>;

export const ClaimTransitionResultSchema = z.object({
  id: IdSchema,
  status: ClaimGroupStatusSchema,
  row_version: z.number().int().positive(),
});
export type ClaimTransitionResult = z.infer<typeof ClaimTransitionResultSchema>;

export const ClaimRowVersionResultSchema = z.object({
  id: IdSchema,
  row_version: z.number().int().positive(),
});
export type ClaimRowVersionResult = z.infer<typeof ClaimRowVersionResultSchema>;

export const ClaimSectionBRowSchema = z.strictObject({
  line_type: z.string().trim().max(40).optional(),
  label: z.string().trim().min(1).max(160),
  invoice_no: z.string().trim().max(100).optional(),
  invoice_amount: ClaimInputMoneySchema.optional(),
  adj_fees: ClaimInputMoneySchema.optional(),
  place_of_loss: z.string().trim().max(255).optional(),
  amount: ClaimInputMoneySchema,
});
export type ClaimSectionBRow = z.infer<typeof ClaimSectionBRowSchema>;

export const ClaimSectionCRowSchema = z.strictObject({
  line_type: z.string().trim().max(40).optional(),
  label: z.string().trim().max(160).optional(),
  rate: ClaimInputMoneySchema.optional(),
  days: z
    .string()
    .regex(/^\d{1,6}(\.\d{1,2})?$/, 'days must have at most 2 decimals')
    .optional(),
  amount: ClaimInputMoneySchema,
});
export type ClaimSectionCRow = z.infer<typeof ClaimSectionCRowSchema>;

export const ClaimSectionBUpdateSchema = z.strictObject({ rows: z.array(ClaimSectionBRowSchema).max(200) });
export type ClaimSectionBUpdate = z.infer<typeof ClaimSectionBUpdateSchema>;

export const ClaimSectionCUpdateSchema = z.strictObject({ rows: z.array(ClaimSectionCRowSchema).max(200) });
export type ClaimSectionCUpdate = z.infer<typeof ClaimSectionCUpdateSchema>;

export const ClaimNoteCreateSchema = z.strictObject({
  body: z.string().trim().min(1).max(2000),
});
export type ClaimNoteCreate = z.infer<typeof ClaimNoteCreateSchema>;

export const ClaimMessageCreateSchema = z.strictObject({
  to_user_id: IdSchema.optional(),
  section: z.enum(['B', 'C']).optional(),
  line_id: IdSchema.optional(),
  body: z.string().trim().min(1).max(2000),
});
export type ClaimMessageCreate = z.infer<typeof ClaimMessageCreateSchema>;

/** Section A correction: the eight components, claim-scoped; never writes back to `casefile_claim`. */
export const ClaimSectionAUpdateSchema = z.strictObject({
  rows: z
    .array(
      z.strictObject({
        line_id: IdSchema,
        trav_mileage: ClaimInputMoneySchema,
        additional: ClaimInputMoneySchema,
        sd_stamps: ClaimInputMoneySchema,
        medical_report: ClaimInputMoneySchema,
        police_doc: ClaimInputMoneySchema,
        jpj_doc: ClaimInputMoneySchema,
        misc: ClaimInputMoneySchema,
        typing: ClaimInputMoneySchema,
        reason: z.string().trim().max(500).optional(),
      }),
    )
    .max(300),
});
export type ClaimSectionAUpdate = z.infer<typeof ClaimSectionAUpdateSchema>;

/** Section B: a casefile lookup plus the eight manually entered components. */
export const ClaimSectionBFullRowSchema = z.strictObject({
  casefile_id: IdSchema,
  trav_mileage: ClaimInputMoneySchema,
  additional: ClaimInputMoneySchema,
  sd_stamps: ClaimInputMoneySchema,
  medical_report: ClaimInputMoneySchema,
  police_doc: ClaimInputMoneySchema,
  jpj_doc: ClaimInputMoneySchema,
  misc: ClaimInputMoneySchema,
  typing: ClaimInputMoneySchema,
  reason: z.string().trim().max(500).optional(),
});
export type ClaimSectionBFullRow = z.infer<typeof ClaimSectionBFullRowSchema>;

export const ClaimSectionBFullUpdateSchema = z.strictObject({
  rows: z.array(ClaimSectionBFullRowSchema).max(100),
});
export type ClaimSectionBFullUpdate = z.infer<typeof ClaimSectionBFullUpdateSchema>;

/** Section C: dynamic descriptions and the fixed report categories. */
export const ClaimSectionCFullRowSchema = z.strictObject({
  line_type: z.string().trim().min(1).max(40),
  label: z.string().trim().max(160).optional(),
  rate: ClaimInputMoneySchema.optional(),
  days: z
    .string()
    .regex(/^\d{1,6}(\.\d{1,2})?$/, 'days must have at most 2 decimals')
    .optional(),
  /** Negative for the travel-advance deduction. */
  amount: ClaimMoneySchema,
});
export type ClaimSectionCFullRow = z.infer<typeof ClaimSectionCFullRowSchema>;

export const ClaimSectionCFullUpdateSchema = z.strictObject({
  rows: z.array(ClaimSectionCFullRowSchema).max(50),
});
export type ClaimSectionCFullUpdate = z.infer<typeof ClaimSectionCFullUpdateSchema>;

/** Section B lookup: the casefile's report fields plus any existing claim that already uses it. */
export const ClaimCasefileLookupSchema = z.object({
  casefile_id: IdSchema,
  casefile_reference: z.string(),
  claim_type: z.string().nullable(),
  file_no: z.string().nullable(),
  vehicle_no: z.string().nullable(),
  insurer_name: z.string().nullable(),
  invoice_no: z.string().nullable(),
  invoice_amount: ClaimMoneySchema.nullable(),
  adj_fees: ClaimMoneySchema.nullable(),
  place_of_loss: z.string().nullable(),
  existing_group_id: IdSchema.nullable(),
  existing_month: ClaimMonthSchema.nullable(),
});
export type ClaimCasefileLookup = z.infer<typeof ClaimCasefileLookupSchema>;

export const RecordReceiptRequestSchema = z.strictObject({
  receipt_no: z.string().trim().min(1).max(60),
  amount: ClaimInputMoneySchema,
  paid_at: IsoDateTimeSchema,
  notes: z.string().max(2000).optional(),
});
export type RecordReceiptRequest = z.infer<typeof RecordReceiptRequestSchema>;

export const CancelReceiptRequestSchema = z.strictObject({
  cancel_reason: z.string().trim().min(1).max(255),
});
export type CancelReceiptRequest = z.infer<typeof CancelReceiptRequestSchema>;

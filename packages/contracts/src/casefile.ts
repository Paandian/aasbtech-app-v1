import { z } from 'zod';

import { BusinessDateSchema, IdSchema, IsoDateTimeSchema, PageQuerySchema } from './common.js';
import { DocumentSchema } from './documents.js';
import { CaseActionCodeSchema, LegacyStageCodeSchema, PhaseCodeSchema, WorkStateCodeSchema } from './workflow.js';

/** Query-string ids arrive as text; coerce them here rather than loosening the shared body `IdSchema`. */
const QueryIdSchema = z.coerce.number().int().positive();

/** V3's tri-state case flag. Every file starts Genuine; only the audited action changes it. */
export const FRAUD_STATUSES = ['GENUINE', 'SUSPECTED_FRAUD', 'FRAUD'] as const;
export const FraudStatusSchema = z.enum(FRAUD_STATUSES);
export type FraudStatus = z.infer<typeof FraudStatusSchema>;

export const FRAUD_STATUS_LABELS: Record<FraudStatus, string> = {
  GENUINE: 'Genuine',
  SUSPECTED_FRAUD: 'Suspected Fraud',
  FRAUD: 'Fraud',
};

/** Offset filters for `GET /casefiles`. Strict, so an unknown filter is a 400 rather than a silent full scan. */
export const CasefileListQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  phase: z.union([PhaseCodeSchema, z.array(PhaseCodeSchema)]).optional(),
  /**
   * The 18 V3 stages. This is the vocabulary the client uses ("show me NEW files"); the server maps each stage to its
   * `(phase, work_state)` pair, so storage stays structural and filtering stays familiar.
   */
  stage: z.union([LegacyStageCodeSchema, z.array(LegacyStageCodeSchema)]).optional(),
  work_state: WorkStateCodeSchema.optional(),
  branch_id: QueryIdSchema.optional(),
  department_id: QueryIdSchema.optional(),
  file_classification_id: QueryIdSchema.optional(),
  insurer_id: QueryIdSchema.optional(),
  /** Business-date window on the received/assigned date (Kuala Lumpur calendar). */
  received_from: BusinessDateSchema.optional(),
  received_to: BusinessDateSchema.optional(),
  /** Active adjuster's username or full name. */
  adjuster: z.string().trim().min(1).max(120).optional(),
  /** Exact active adjuster user id, used by the Detail-Search picker. */
  adjuster_id: QueryIdSchema.optional(),
  /** Detail-Search direct fields. */
  vehicle_no: z.string().trim().min(1).max(32).optional(),
  reference: z.string().trim().min(1).max(120).optional(),
  /** Export only: apply the current page window instead of the whole filtered set. */
  page_only: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  /** FREE-TEXT search on claim no, vehicle no, insured name and AASB reference. Server-side only. */
  q: z.string().trim().min(1).max(120).optional(),
  archived: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  fraud_status: FraudStatusSchema.optional(),
});
export type CasefileListQuery = z.infer<typeof CasefileListQuerySchema>;

/** Row shape for lists. Named ids travel as ids; the client resolves labels from its reference-data cache. */
export const CasefileSummarySchema = z.object({
  id: IdSchema,
  /**
   * The client-facing AASB reference, e.g. `AA/TPBI/BI/236982/26/KL`. Built server-side from the same parts V3 used
   * (department name, classification code, id, two-digit creation year in Kuala Lumpur, branch code), so every consumer
   * shows the same string.
   */
  reference: z.string(),
  phase: PhaseCodeSchema,
  work_state: WorkStateCodeSchema,
  /** Computed from phase + work_state; present so V3 labels and exports stay identical. */
  legacy_stage: z.string().nullable(),
  branch_id: IdSchema.nullable(),
  branch_name: z.string().nullable(),
  department_id: IdSchema.nullable(),
  file_classification_id: IdSchema.nullable(),
  insurer_id: IdSchema.nullable(),
  insurer_name: z.string().nullable(),
  /** Active ADJUSTER assignment, resolved server-side. V3 lists the username; falls back to the full name. */
  adjuster_name: z.string().nullable(),
  claim_no: z.string().nullable(),
  vehicle_no: z.string().nullable(),
  insured_name: z.string().nullable(),
  received_at: BusinessDateSchema.nullable(),
  invoiced_at: BusinessDateSchema.nullable(),
  closed_at: BusinessDateSchema.nullable(),
  /** Days since the assignment/received date, using the same rule as V3's DAYS column. */
  days_open: z.number().int().min(0).nullable(),
  tat_alert_days: z.number().int().min(0).nullable(),
  tat_max_days: z.number().int().min(0).nullable(),
  tat_state: z.enum(['none', 'ok', 'alert', 'overdue']),
  is_flagged: z.boolean(),
  fraud_status: FraudStatusSchema,
  row_version: z.number().int().positive(),
  updated_at: IsoDateTimeSchema,
});
export type CasefileSummary = z.infer<typeof CasefileSummarySchema>;

/** Four queue signals for Casefiles Home; one aggregate call, not four list queries. */
export const CasefileStatsSchema = z.object({
  active: z.number().int().min(0),
  archived: z.number().int().min(0),
  tat_due_today: z.number().int().min(0),
  new_pending: z.number().int().min(0),
  tat_alert: z.number().int().min(0),
  tat_overdue: z.number().int().min(0),
  tat_total: z.number().int().min(0),
});
export type CasefileStats = z.infer<typeof CasefileStatsSchema>;

/** The top TAT-attention rows for the Welcome page and login dialog; bounded, so it is not a second list. */
export const CasefileTatAttentionSchema = z.object({
  alert: z.array(CasefileSummarySchema),
  overdue: z.array(CasefileSummarySchema),
});
export type CasefileTatAttention = z.infer<typeof CasefileTatAttentionSchema>;

/** The Listing page groups counts by department or branch; the drill-down reuses the normal queue endpoint. */
export const CasefileListingDimensionSchema = z.enum(['department', 'branch']);
export type CasefileListingDimension = z.infer<typeof CasefileListingDimensionSchema>;

export const CasefileListingQuerySchema = z.strictObject({
  group_by: CasefileListingDimensionSchema,
});

export const CasefileListingGroupSchema = z.object({
  id: IdSchema,
  code: z.string(),
  name: z.string(),
  total: z.number().int().min(0),
  active: z.number().int().min(0),
  archived: z.number().int().min(0),
  stages: z.record(z.string(), z.number().int().min(0)),
});
export type CasefileListingGroup = z.infer<typeof CasefileListingGroupSchema>;

export const CasefileListingSchema = z.object({
  group_by: CasefileListingDimensionSchema,
  groups: z.array(CasefileListingGroupSchema),
});
export type CasefileListing = z.infer<typeof CasefileListingSchema>;

/** Personal queue bulk acceptance. The server resolves the action from the caller's active assignment role. */
export const CasefileBulkAcceptSchema = z.strictObject({
  ids: z.array(IdSchema).min(1).max(100),
  expected_versions: z.record(z.string(), z.number().int().positive()).optional(),
});
export type CasefileBulkAccept = z.infer<typeof CasefileBulkAcceptSchema>;

export const CasefileBulkAcceptResultSchema = z.object({
  results: z.array(
    z.object({
      id: IdSchema,
      ok: z.boolean(),
      error: z.string().optional(),
    }),
  ),
});
export type CasefileBulkAcceptResult = z.infer<typeof CasefileBulkAcceptResultSchema>;

export const NamedRefSchema = z.object({ id: IdSchema, name: z.string() });
export type NamedRef = z.infer<typeof NamedRefSchema>;

export const CasefileAssignmentSchema = z.object({
  id: IdSchema,
  role_type: z.enum(['BRANCH', 'ADJUSTER', 'EDITOR', 'CLERK']),
  user_id: IdSchema,
  user_name: z.string(),
  branch_id: IdSchema.nullable(),
  assigned_at: IsoDateTimeSchema,
  accepted_at: IsoDateTimeSchema.nullable(),
  ended_at: IsoDateTimeSchema.nullable(),
  end_reason: z.string().nullable(),
});
export type CasefileAssignment = z.infer<typeof CasefileAssignmentSchema>;

/** Money travels as a decimal string so no binary float rounding is introduced between database and browser. */
export const MoneySchema = z.string().regex(/^-?\d+\.\d{2}$/);

/** A claim component is never negative; the dialog formats every value to two places before sending it. */
export const ClaimAmountSchema = z
  .string()
  .regex(/^\d{1,10}\.\d{2}$/, 'amount must be a non-negative decimal with 2 places');

/** The eight amounts V3 captures when the adjuster completes the investigation. */
export const TransitionClaimSchema = z.strictObject({
  mileage: ClaimAmountSchema,
  additional: ClaimAmountSchema,
  sd_stamps: ClaimAmountSchema,
  medical_report: ClaimAmountSchema,
  police_doc: ClaimAmountSchema,
  jpj_doc: ClaimAmountSchema,
  misc: ClaimAmountSchema,
  typing: ClaimAmountSchema,
});
export type TransitionClaim = z.infer<typeof TransitionClaimSchema>;

export const CasefileClaimSchema = z.object({
  adjuster_id: IdSchema,
  mileage: MoneySchema,
  additional: MoneySchema,
  sd_stamps: MoneySchema,
  medical_report: MoneySchema,
  police_doc: MoneySchema,
  jpj_doc: MoneySchema,
  misc: MoneySchema,
  typing: MoneySchema,
  total: MoneySchema,
});
export type CasefileClaim = z.infer<typeof CasefileClaimSchema>;

/**
 * Read-only detail. NRIC values are never returned: the columns hold sealed ciphertext, and the UI only needs to know
 * that one is on file. Decryption is a separate permission in P5-02.
 */
export const CasefileDetailSchema = CasefileSummarySchema.extend({
  reference_no: z.string().nullable(),
  branch: NamedRefSchema.nullable(),
  department: NamedRefSchema.nullable(),
  file_classification: NamedRefSchema.nullable(),
  insurer: NamedRefSchema.nullable(),
  handler: NamedRefSchema.nullable(),
  state: NamedRefSchema.nullable(),
  district: NamedRefSchema.nullable(),

  vehicle_model: z.string().nullable(),
  date_of_loss: BusinessDateSchema.nullable(),
  time_of_loss: z.string().nullable(),
  place_of_loss: z.string().nullable(),
  postcode: z.string().nullable(),

  insured_name: z.string().nullable(),
  insured_nric_on_file: z.boolean(),
  insured_phone: z.string().nullable(),
  insured_email: z.string().nullable(),
  driver_name: z.string().nullable(),
  driver_nric_on_file: z.boolean(),
  driver_phone: z.string().nullable(),
  driver_email: z.string().nullable(),

  policy_no: z.string().nullable(),
  cover_from: BusinessDateSchema.nullable(),
  cover_to: BusinessDateSchema.nullable(),
  police_report_no: z.string().nullable(),
  police_report_date: BusinessDateSchema.nullable(),

  solicitor_name: z.string().nullable(),
  solicitor_phone: z.string().nullable(),
  solicitor_email: z.string().nullable(),
  counsel_name: z.string().nullable(),
  counsel_phone: z.string().nullable(),
  counsel_email: z.string().nullable(),

  third_party_name: z.string().nullable(),
  third_party_nric_on_file: z.boolean(),
  third_party_phone: z.string().nullable(),
  third_party_email: z.string().nullable(),
  third_party_vehicle_no: z.string().nullable(),
  third_party_vehicle_model: z.string().nullable(),
  third_party_solicitor: z.string().nullable(),
  third_party_solicitor_email: z.string().nullable(),

  insurer_comment: z.string().nullable(),
  flag_reason: z.string().nullable(),
  fraud_status_label: z.string(),

  insurer_assigned_at: BusinessDateSchema.nullable(),
  invoice_no: z.string().nullable(),
  invoice_total: MoneySchema.nullable(),
  invoice_fee_note: z.string().nullable(),
  dispatched_at: BusinessDateSchema.nullable(),
  cancelled_at: BusinessDateSchema.nullable(),
  cancelled_by: IdSchema.nullable(),
  cancel_reason: z.string().nullable(),
  created_at: IsoDateTimeSchema,

  assignments: z.array(CasefileAssignmentSchema),
  claim: CasefileClaimSchema.nullable(),
  document_counts: z.record(z.string(), z.number().int().min(0)),
});
export type CasefileDetail = z.infer<typeof CasefileDetailSchema>;

/** `PATCH /casefiles/:id/fraud-status` - an audited status change with a mandatory remark. */
export const CasefileFraudStatusUpdateSchema = z.strictObject({
  status: FraudStatusSchema,
  remark: z.string().trim().min(1).max(2000),
  expected_version: z.number().int().positive(),
});
export type CasefileFraudStatusUpdate = z.infer<typeof CasefileFraudStatusUpdateSchema>;

export const CasefileFraudStatusResultSchema = z.object({
  id: IdSchema,
  fraud_status: FraudStatusSchema,
  fraud_status_label: z.string(),
  row_version: z.number().int().positive(),
});
export type CasefileFraudStatusResult = z.infer<typeof CasefileFraudStatusResultSchema>;

/**
 * NRIC decryption is a separate permission and a separate request per field, so every disclosure carries its own audit
 * event. `value` is `null` when the V3 source had no NRIC for that person.
 */
export const CasefileNricFieldSchema = z.enum(['insured', 'driver', 'third_party']);
export type CasefileNricField = z.infer<typeof CasefileNricFieldSchema>;

export const CasefileNricRevealSchema = z.strictObject({
  field: CasefileNricFieldSchema,
});
export type CasefileNricReveal = z.infer<typeof CasefileNricRevealSchema>;

export const CasefileNricSchema = z.object({
  field: CasefileNricFieldSchema,
  value: z.string().nullable(),
});
export type CasefileNric = z.infer<typeof CasefileNricSchema>;

/**
 * Detail-Search is a tenant-wide read-only lookup. It carries the final-report documents so the dialog can list and
 * download them without a second scoped document request.
 */
export const CasefileSearchDetailSchema = CasefileDetailSchema.extend({
  created_by_name: z.string().nullable(),
  final_reports: z.array(DocumentSchema),
});
export type CasefileSearchDetail = z.infer<typeof CasefileSearchDetailSchema>;

/**
 * `POST /casefiles` — the V3 Add Case dialog.
 *
 * Required fields match V3 (`Home.vue`): department, insurer, claim number, date of assignment, date of loss and the
 * insurer's comment. Branch and classification stay optional. The service stores the assignment date in both
 * `received_at` and `insurer_assigned_at` for an organic file, the same split the migration applies (CMP-11).
 */
export const CasefileCreateSchema = z.strictObject({
  department_id: IdSchema,
  file_classification_id: IdSchema.nullable().optional(),
  branch_id: IdSchema.nullable().optional(),
  insurer_id: IdSchema,
  handler_id: IdSchema.nullable().optional(),
  claim_no: z.string().trim().min(1).max(60),
  date_of_assignment: BusinessDateSchema,
  date_of_loss: BusinessDateSchema,
  vehicle_no: z.string().trim().max(40).optional(),
  state_id: IdSchema.nullable().optional(),
  place_of_loss: z.string().trim().max(255).optional(),
  insured_name: z.string().trim().max(160).optional(),
  insurer_comment: z.string().trim().min(1).max(5000),
});
export type CasefileCreate = z.infer<typeof CasefileCreateSchema>;

/**
 * The editable record HQ sends with `ASSIGN_BRANCH`. It is the create field set without the destination branch, which
 * travels as `branch_id` on the transition itself.
 */
export const CasefileAssignFieldsSchema = CasefileCreateSchema.omit({ branch_id: true });
export type CasefileAssignFields = z.infer<typeof CasefileAssignFieldsSchema>;

export const CasefileCreateResultSchema = z.object({
  id: IdSchema,
  reference: z.string(),
});
export type CasefileCreateResult = z.infer<typeof CasefileCreateResultSchema>;

/**
 * `PATCH /casefiles/:id` — fields only. `phase` and `work_state` are deliberately absent: the only workflow write is
 * `POST /casefiles/:id/transitions`. `.strictObject` makes an attempt to patch them a 400, not a silent no-op.
 */
export const CasefilePatchSchema = z.strictObject({
  branch_id: IdSchema.nullable().optional(),
  department_id: IdSchema.nullable().optional(),
  file_classification_id: IdSchema.nullable().optional(),
  insurer_id: IdSchema.nullable().optional(),
  handler_id: IdSchema.nullable().optional(),

  claim_no: z.string().max(60).nullable().optional(),
  vehicle_no: z.string().max(40).nullable().optional(),
  vehicle_model: z.string().max(80).nullable().optional(),
  date_of_loss: BusinessDateSchema.nullable().optional(),
  /** The V3 dialog's "Date of Assignment"; stored as the day the firm received the file. */
  received_at: BusinessDateSchema.nullable().optional(),
  insurer_assigned_at: BusinessDateSchema.nullable().optional(),
  state_id: IdSchema.nullable().optional(),
  district_id: IdSchema.nullable().optional(),
  time_of_loss: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/)
    .nullable()
    .optional(),
  place_of_loss: z.string().max(255).nullable().optional(),
  postcode: z.string().max(12).nullable().optional(),

  insured_name: z.string().max(160).nullable().optional(),
  insured_nric: z.string().max(20).nullable().optional(),
  insured_phone: z.string().max(40).nullable().optional(),
  insured_email: z.email().max(160).nullable().optional(),

  driver_name: z.string().max(160).nullable().optional(),
  driver_nric: z.string().max(20).nullable().optional(),
  driver_phone: z.string().max(40).nullable().optional(),
  driver_email: z.email().max(160).nullable().optional(),

  policy_no: z.string().max(80).nullable().optional(),
  cover_from: BusinessDateSchema.nullable().optional(),
  cover_to: BusinessDateSchema.nullable().optional(),
  police_report_no: z.string().max(80).nullable().optional(),
  police_report_date: BusinessDateSchema.nullable().optional(),

  solicitor_name: z.string().max(160).nullable().optional(),
  solicitor_phone: z.string().max(40).nullable().optional(),
  solicitor_email: z.email().max(160).nullable().optional(),
  counsel_name: z.string().max(160).nullable().optional(),
  counsel_phone: z.string().max(40).nullable().optional(),
  counsel_email: z.email().max(160).nullable().optional(),

  third_party_name: z.string().max(160).nullable().optional(),
  third_party_phone: z.string().max(40).nullable().optional(),
  third_party_email: z.email().max(160).nullable().optional(),
  third_party_vehicle_no: z.string().max(40).nullable().optional(),
  third_party_vehicle_model: z.string().max(80).nullable().optional(),

  insurer_comment: z.string().max(5000).nullable().optional(),
  is_flagged: z.boolean().optional(),
  flag_reason: z.string().max(255).nullable().optional(),

  /** Optimistic lock. Mismatch → 409 STALE_VERSION (srs/to-be/02 "Concurrency"). */
  expected_version: z.number().int().positive(),
});
export type CasefilePatch = z.infer<typeof CasefilePatchSchema>;

/**
 * `POST /casefiles/:id/transfers` — move an adjuster or clerk to another person without changing the phase. A branch
 * cannot be transferred here; branch assignment is the HQ handoff and is deliberately absent.
 */
export const CasefileTransferSchema = z.strictObject({
  role: z.enum(['ADJUSTER', 'CLERK']),
  assignee_user_id: IdSchema,
  comment: z.string().max(2000).optional(),
  expected_version: z.number().int().positive(),
});
export type CasefileTransfer = z.infer<typeof CasefileTransferSchema>;

export const CasefileTransferResultSchema = z.object({
  id: IdSchema,
  row_version: z.number().int().positive(),
});
export type CasefileTransferResult = z.infer<typeof CasefileTransferResultSchema>;

/** `POST /casefiles/:id/transitions` — the only workflow write. */
export const TransitionRequestSchema = z.strictObject({
  action: CaseActionCodeSchema,
  /** Required by the actions that hand the file to a person (adjuster, editor, clerk). */
  assignee_user_id: IdSchema.optional(),
  /** Required by `ASSIGN_BRANCH`: the branch the file moves into. */
  branch_id: IdSchema.optional(),
  /** `ASSIGN_BRANCH` only: the full record HQ is sending to the branch, applied with the branch change in one write. */
  casefile: CasefileAssignFieldsSchema.optional(),
  comment: z.string().max(2000).optional(),
  /** Required by `COMPLETE_INVESTIGATION`: the eight amounts V3 captures before editing starts. */
  claim: TransitionClaimSchema.optional(),
  /** Required by `INVOICE`: the three values V3 captures at finalisation. */
  invoice: z
    .strictObject({
      invoice_no: z.string().min(1).max(100),
      invoice_total: MoneySchema,
      invoice_fee_note: z.string().max(2000).optional(),
    })
    .optional(),
  expected_version: z.number().int().positive().optional(),
});
export type TransitionRequest = z.infer<typeof TransitionRequestSchema>;

/** One action the caller may take from the file's current position. */
export const AvailableTransitionSchema = z.object({
  action: CaseActionCodeSchema,
  to_phase: PhaseCodeSchema,
  to_state: WorkStateCodeSchema,
  requires_comment: z.boolean(),
  requires_assignee_role: z.string().nullable(),
  requires_assignee: z.boolean(),
  /** The assignment role this action creates, so the dialog knows whom to list. */
  assigns_role: z.enum(['BRANCH', 'ADJUSTER', 'EDITOR', 'CLERK']).nullable(),
});
export type AvailableTransition = z.infer<typeof AvailableTransitionSchema>;

export const CasefileEventSchema = z.object({
  id: IdSchema,
  event_code: z.string(),
  phase_from: PhaseCodeSchema.nullable(),
  phase_to: PhaseCodeSchema.nullable(),
  state_from: WorkStateCodeSchema.nullable(),
  state_to: WorkStateCodeSchema.nullable(),
  actor_user_id: IdSchema.nullable(),
  source: z.enum(['API', 'MIGRATION', 'SYSTEM']),
  payload: z.unknown().nullable(),
  occurred_at: IsoDateTimeSchema,
});
export type CasefileEvent = z.infer<typeof CasefileEventSchema>;

/** The activity feed is the event row plus the resolved actor name; the browser never queries users separately. */
export const CasefileActivitySchema = CasefileEventSchema.extend({
  actor_name: z.string().nullable(),
});
export type CasefileActivity = z.infer<typeof CasefileActivitySchema>;

export const CasefileActivityQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type CasefileActivityQuery = z.infer<typeof CasefileActivityQuerySchema>;

/** A file comment. The thread is append-only in P5-06; management may soft-delete. */
export const CasefileCommentSchema = z.object({
  id: IdSchema,
  user_id: IdSchema,
  user_name: z.string(),
  body: z.string(),
  created_at: IsoDateTimeSchema,
  edited_at: IsoDateTimeSchema.nullable(),
});
export type CasefileComment = z.infer<typeof CasefileCommentSchema>;

export const CasefileCommentCreateSchema = z.strictObject({
  body: z.string().trim().min(1).max(2000),
});
export type CasefileCommentCreate = z.infer<typeof CasefileCommentCreateSchema>;

export const TransitionResponseSchema = z.object({
  data: z.object({
    casefile: z.object({
      id: IdSchema,
      phase: PhaseCodeSchema,
      work_state: WorkStateCodeSchema,
      row_version: z.number().int().positive(),
    }),
    event: z.object({
      id: IdSchema,
      event_code: z.string(),
      occurred_at: IsoDateTimeSchema,
    }),
  }),
});
export type TransitionResponse = z.infer<typeof TransitionResponseSchema>;

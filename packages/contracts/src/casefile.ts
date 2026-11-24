import { z } from 'zod';

import { BusinessDateSchema, IdSchema, IsoDateTimeSchema, PageQuerySchema } from './common.js';
import { CaseActionCodeSchema, PhaseCodeSchema, WorkStateCodeSchema } from './workflow.js';

/** Offset filters for `GET /casefiles`. Strict, so an unknown filter is a 400 rather than a silent full scan. */
export const CasefileListQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  phase: PhaseCodeSchema.optional(),
  work_state: WorkStateCodeSchema.optional(),
  branch_id: IdSchema.optional(),
  department_id: IdSchema.optional(),
  file_classification_id: IdSchema.optional(),
  insurer_id: IdSchema.optional(),
  /** FREE-TEXT search on claim no, vehicle no, insured name and AASB reference. Server-side only. */
  q: z.string().trim().min(1).max(120).optional(),
  archived: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});
export type CasefileListQuery = z.infer<typeof CasefileListQuerySchema>;

/** Row shape for lists. Named ids travel as ids; the client resolves labels from its reference-data cache. */
export const CasefileSummarySchema = z.object({
  id: IdSchema,
  phase: PhaseCodeSchema,
  work_state: WorkStateCodeSchema,
  /** Computed from phase + work_state; present so V3 labels and exports stay identical. */
  legacy_stage: z.string().nullable(),
  branch_id: IdSchema.nullable(),
  department_id: IdSchema.nullable(),
  file_classification_id: IdSchema.nullable(),
  insurer_id: IdSchema.nullable(),
  claim_no: z.string().nullable(),
  vehicle_no: z.string().nullable(),
  insured_name: z.string().nullable(),
  received_at: BusinessDateSchema.nullable(),
  invoiced_at: BusinessDateSchema.nullable(),
  closed_at: BusinessDateSchema.nullable(),
  is_flagged: z.boolean(),
  row_version: z.number().int().positive(),
  updated_at: IsoDateTimeSchema,
});
export type CasefileSummary = z.infer<typeof CasefileSummarySchema>;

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

/** `POST /casefiles/:id/transitions` — the only workflow write. */
export const TransitionRequestSchema = z.strictObject({
  action: CaseActionCodeSchema,
  assignee_user_id: IdSchema.optional(),
  comment: z.string().max(2000).optional(),
  expected_version: z.number().int().positive().optional(),
});
export type TransitionRequest = z.infer<typeof TransitionRequestSchema>;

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

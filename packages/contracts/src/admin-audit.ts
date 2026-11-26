import { z } from 'zod';

import { BusinessDateSchema, IdSchema, IsoDateTimeSchema, PageMetaSchema } from './common.js';
import { PhaseCodeSchema, WorkStateCodeSchema } from './workflow.js';

/**
 * ADM-3 global audit. Two read-only feeds share one page: security/administration rows from `audit_event` and casefile
 * rows from `casefile_event`. The API redacts sensitive keys before serialising; the UI never receives a stored secret.
 *
 * There is no mutation here. Export is super-admin only (D2) and is a separate endpoint so the list stays paginated.
 */

export const AdminAuditTabSchema = z.enum(['security', 'casefile']);
export type AdminAuditTab = z.infer<typeof AdminAuditTabSchema>;

export const AdminAuditSourceSchema = z.enum(['API', 'MIGRATION', 'SYSTEM']);
export type AdminAuditSource = z.infer<typeof AdminAuditSourceSchema>;

/**
 * `from`/`to` are business dates in Kuala Lumpur; the service turns `to` into the start of the following day so the
 * whole selected day is included. `order` only moves along `occurred_at`.
 */
export const AdminAuditListQuerySchema = z
  .strictObject({
    tab: AdminAuditTabSchema.default('security'),
    page: z.coerce.number().int().min(1).default(1),
    page_size: z.coerce.number().int().min(1).max(100).default(50),
    order: z.enum(['newest', 'oldest']).default('newest'),
    from: BusinessDateSchema.optional(),
    to: BusinessDateSchema.optional(),
    /** Username or full name. The service resolves it to actor ids before querying. */
    actor: z.string().trim().min(1).max(120).optional(),
    /** Action code (`AUTH_SIGNIN`, `ADMIN_MASTER_UPDATED`, …) or casefile event code. Contains match. */
    code: z.string().trim().min(1).max(60).optional(),
    /** Security tab only: `user`, `branch`, `department`, … */
    entity_type: z.string().trim().min(1).max(40).optional(),
    entity_id: z.coerce.number().int().positive().optional(),
    /** Casefile tab only: a numeric id or an AASB reference such as AA/TPBI/BI/236982/26/KL. */
    casefile: z.string().trim().min(1).max(120).optional(),
    /** Casefile tab only. Security rows are always `API`. */
    source: AdminAuditSourceSchema.optional(),
  })
  .refine((value) => value.from === undefined || value.to === undefined || value.from <= value.to, {
    message: 'The start date cannot be after the end date',
    path: ['to'],
  });

export type AdminAuditListQuery = z.infer<typeof AdminAuditListQuerySchema>;

const ActorFields = {
  actor_user_id: IdSchema.nullable(),
  actor_name: z.string().nullable(),
};

export const AdminAuditSecurityRowSchema = z.object({
  kind: z.literal('security'),
  id: IdSchema,
  occurred_at: IsoDateTimeSchema,
  ...ActorFields,
  action: z.string(),
  entity_type: z.string().nullable(),
  entity_id: IdSchema.nullable(),
  source: z.literal('API'),
  summary: z.string().nullable(),
  ip: z.string().nullable(),
  user_agent: z.string().nullable(),
  before: z.unknown().nullable(),
  after: z.unknown().nullable(),
});

export type AdminAuditSecurityRow = z.infer<typeof AdminAuditSecurityRowSchema>;

export const AdminAuditCasefileRowSchema = z.object({
  kind: z.literal('casefile'),
  id: IdSchema,
  occurred_at: IsoDateTimeSchema,
  ...ActorFields,
  event_code: z.string(),
  phase_from: PhaseCodeSchema.nullable(),
  phase_to: PhaseCodeSchema.nullable(),
  state_from: WorkStateCodeSchema.nullable(),
  state_to: WorkStateCodeSchema.nullable(),
  casefile_id: IdSchema,
  casefile_reference: z.string(),
  source: AdminAuditSourceSchema,
  summary: z.string().nullable(),
  payload: z.unknown().nullable(),
});

export type AdminAuditCasefileRow = z.infer<typeof AdminAuditCasefileRowSchema>;

export const AdminAuditRowSchema = z.discriminatedUnion('kind', [
  AdminAuditSecurityRowSchema,
  AdminAuditCasefileRowSchema,
]);

export type AdminAuditRow = z.infer<typeof AdminAuditRowSchema>;

export const AdminAuditPageSchema = z.object({
  data: z.array(AdminAuditRowSchema),
  meta: PageMetaSchema,
});

export type AdminAuditPage = z.infer<typeof AdminAuditPageSchema>;

/** One row for the super-only CSV. It is deliberately flat and contains no before/after blob. */
export const AdminAuditExportRowSchema = z.object({
  occurred_at: IsoDateTimeSchema,
  actor: z.string(),
  action: z.string(),
  entity: z.string(),
  summary: z.string(),
  source: AdminAuditSourceSchema,
});

export type AdminAuditExportRow = z.infer<typeof AdminAuditExportRowSchema>;

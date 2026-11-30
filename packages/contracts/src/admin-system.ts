import { z } from 'zod';

import { IdSchema, IsoDateTimeSchema, PageMetaSchema } from './common.js';

/**
 * ADM-4 system & operations. These routes are super-administrator only and read or change tenant-wide operational
 * state: typed settings, email transport tests, the outbox, refresh-token families, document storage and service status.
 *
 * No endpoint here exposes a secret. SMTP credentials stay in the deployment environment (D6).
 */

/* Settings ----------------------------------------------------------------------------------------------------- */

export const ADMIN_SETTING_GROUPS = ['maintenance', 'email', 'claims', 'notifications', 'jobs'] as const;
export const AdminSettingGroupSchema = z.enum(ADMIN_SETTING_GROUPS);
export type AdminSettingGroup = z.infer<typeof AdminSettingGroupSchema>;

export const AdminSettingTypeSchema = z.enum(['boolean', 'string', 'number', 'email', 'datetime']);
export type AdminSettingType = z.infer<typeof AdminSettingTypeSchema>;

export const AdminSettingSchema = z.object({
  key: z.string(),
  group: AdminSettingGroupSchema,
  label: z.string(),
  type: AdminSettingTypeSchema,
  value: z.unknown(),
  default: z.unknown(),
  hint: z.string().nullable(),
  min: z.number().nullable(),
  max: z.number().nullable(),
  read_only: z.boolean(),
});

export type AdminSetting = z.infer<typeof AdminSettingSchema>;

export const AdminSettingGroupViewSchema = z.object({
  code: AdminSettingGroupSchema,
  title: z.string(),
  description: z.string(),
  settings: z.array(AdminSettingSchema),
});

export type AdminSettingGroupView = z.infer<typeof AdminSettingGroupViewSchema>;

export const AdminMaintenanceStateSchema = z.object({
  enabled: z.boolean(),
  active: z.boolean(),
  state: z.enum(['off', 'scheduled', 'active', 'expired']),
  message: z.string(),
  starts_at: IsoDateTimeSchema.nullable(),
  ends_at: IsoDateTimeSchema.nullable(),
});

export type AdminMaintenanceState = z.infer<typeof AdminMaintenanceStateSchema>;

/** Values the deployment owns; shown read-only on the Settings page. */
export const AdminEffectiveSettingsSchema = z.object({
  access_token_minutes: z.number(),
  refresh_days: z.number(),
  password_reset_minutes: z.number(),
  mail_transport: z.enum(['log', 'smtp']),
  mail_from: z.string(),
  web_url: z.string(),
  release: z.string(),
  node: z.string(),
});

export type AdminEffectiveSettings = z.infer<typeof AdminEffectiveSettingsSchema>;

export const AdminSettingsSchema = z.object({
  groups: z.array(AdminSettingGroupViewSchema),
  maintenance: AdminMaintenanceStateSchema,
  effective: AdminEffectiveSettingsSchema,
  updated_at: IsoDateTimeSchema.nullable(),
});

export type AdminSettings = z.infer<typeof AdminSettingsSchema>;

const NullableIso = IsoDateTimeSchema.nullable();

export const AdminSettingsUpdateSchema = z
  .strictObject({
    'maintenance.enabled': z.boolean().optional(),
    'maintenance.message': z.string().trim().max(500).optional(),
    'maintenance.starts_at': NullableIso.optional(),
    'maintenance.ends_at': NullableIso.optional(),
    'email.test_recipient': z.union([z.email().max(160), z.literal('')]).optional(),
    'claims.manager_review_days': z.number().int().min(0).max(60).optional(),
    'claims.payroll_review_days': z.number().int().min(0).max(60).optional(),
    'claims.minimum_amount': z.number().min(0).max(1_000_000_000).optional(),
    'claims.adjuster_lock_day': z.number().int().min(1).max(28).optional(),
    'claims.allow_manual_group': z.boolean().optional(),
    'claims.correction_hours': z.number().int().min(1).max(720).optional(),
    'notifications.enabled': z.boolean().optional(),
    'jobs.merimen.enabled': z.boolean().optional(),
    'jobs.merimen.processed_days': z.number().int().min(0).max(3_650).optional(),
    'jobs.merimen.error_days': z.number().int().min(0).max(3_650).optional(),
    'jobs.merimen.raw_days': z.number().int().min(0).max(3_650).optional(),
    'jobs.merimen.row_days': z.number().int().min(0).max(3_650).optional(),
    'jobs.tat_alerts.enabled': z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one setting is required')
  .superRefine((value, context) => {
    const starts = value['maintenance.starts_at'];
    const ends = value['maintenance.ends_at'];
    if (starts !== undefined && starts !== null && ends !== undefined && ends !== null && starts >= ends) {
      context.addIssue({
        code: 'custom',
        path: ['maintenance.ends_at'],
        message: 'The maintenance window must end after it starts',
      });
    }
  });

export type AdminSettingsUpdate = z.infer<typeof AdminSettingsUpdateSchema>;

/** The unauthenticated sign-in banner. It contains the message and window, never the tenant's users or settings. */
export const PublicMaintenanceSchema = AdminMaintenanceStateSchema;
export type PublicMaintenance = z.infer<typeof PublicMaintenanceSchema>;

/* Email -------------------------------------------------------------------------------------------------------- */

export const AdminEmailInfoSchema = z.object({
  transport: z.enum(['log', 'smtp']),
  from: z.string(),
  web_url: z.string(),
  smtp: z
    .object({
      host: z.string(),
      port: z.number().int(),
      secure: z.boolean(),
      has_auth: z.boolean(),
    })
    .nullable(),
  test_recipient: z.string().nullable(),
});

export type AdminEmailInfo = z.infer<typeof AdminEmailInfoSchema>;

export const AdminEmailTestSchema = z.strictObject({
  to: z.email().max(160).optional(),
});

export type AdminEmailTest = z.infer<typeof AdminEmailTestSchema>;

export const AdminEmailTestResultSchema = z.object({
  transport: z.enum(['log', 'smtp']),
  to: z.string(),
  sent: z.boolean(),
  logged: z.boolean(),
  message: z.string(),
});

export type AdminEmailTestResult = z.infer<typeof AdminEmailTestResultSchema>;

/* Jobs and outbox ---------------------------------------------------------------------------------------------- */

export const AdminJobStatusSchema = z.enum(['RUNNING', 'OK', 'FAILED']);
export type AdminJobStatus = z.infer<typeof AdminJobStatusSchema>;

export const AdminJobRunSchema = z.object({
  id: IdSchema,
  job_code: z.string(),
  status: AdminJobStatusSchema,
  started_at: IsoDateTimeSchema,
  finished_at: IsoDateTimeSchema.nullable(),
  duration_ms: z.number().int().min(0).nullable(),
  stats: z.unknown().nullable(),
  error: z.string().nullable(),
});

export type AdminJobRun = z.infer<typeof AdminJobRunSchema>;

export const AdminJobListQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(25),
  status: AdminJobStatusSchema.optional(),
  job_code: z.string().trim().min(1).max(60).optional(),
});

export type AdminJobListQuery = z.infer<typeof AdminJobListQuerySchema>;

export const AdminOutboxSummarySchema = z.object({
  queued: z.number().int().min(0),
  failed: z.number().int().min(0),
  sending: z.number().int().min(0),
  sent_24h: z.number().int().min(0),
});

export type AdminOutboxSummary = z.infer<typeof AdminOutboxSummarySchema>;

export const AdminOutboxRowSchema = z.object({
  id: IdSchema,
  channel: z.string(),
  template_code: z.string(),
  user_id: IdSchema,
  user_name: z.string().nullable(),
  user_email: z.string().nullable(),
  status: z.string(),
  attempts: z.number().int().min(0),
  last_error: z.string().nullable(),
  scheduled_at: IsoDateTimeSchema,
});

export type AdminOutboxRow = z.infer<typeof AdminOutboxRowSchema>;

export const AdminJobsViewSchema = z.object({
  runs: z.object({ data: z.array(AdminJobRunSchema), meta: PageMetaSchema }),
  outbox: AdminOutboxSummarySchema,
  failed_rows: z.array(AdminOutboxRowSchema),
});

export type AdminJobsView = z.infer<typeof AdminJobsViewSchema>;

export const AdminOutboxRetryResultSchema = z.object({
  id: IdSchema,
  status: z.string(),
  attempts: z.number().int().min(0),
});

export type AdminOutboxRetryResult = z.infer<typeof AdminOutboxRetryResultSchema>;

/* Active sessions ---------------------------------------------------------------------------------------------- */

export const AdminSessionRowSchema = z.object({
  /** Every live refresh-token family for this user/device/address. One admin row = one device, not one sign-in. */
  family_ids: z.array(z.string()).min(1),
  families: z.number().int().positive(),
  user_id: IdSchema,
  username: z.string(),
  full_name: z.string(),
  email: z.string().nullable(),
  user_agent: z.string().nullable(),
  ip: z.string().nullable(),
  created_at: IsoDateTimeSchema,
  expires_at: IsoDateTimeSchema,
  last_seen_at: IsoDateTimeSchema.nullable(),
  mfa_enabled: z.boolean(),
});

export type AdminSessionRow = z.infer<typeof AdminSessionRowSchema>;

export const AdminSessionListQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().min(1).max(120).optional(),
});

export type AdminSessionListQuery = z.infer<typeof AdminSessionListQuerySchema>;

export const AdminSessionPageSchema = z.object({
  data: z.array(AdminSessionRowSchema),
  meta: PageMetaSchema,
});

export type AdminSessionPage = z.infer<typeof AdminSessionPageSchema>;

export const AdminSessionRevokeResultSchema = z.object({
  family_id: z.string(),
  revoked: z.boolean(),
});

export type AdminSessionRevokeResult = z.infer<typeof AdminSessionRevokeResultSchema>;

/* Storage ------------------------------------------------------------------------------------------------------ */

export const AdminStorageSectionSchema = z.object({
  section_code: z.string(),
  documents: z.number().int().min(0),
  size_bytes: z.number().int().min(0),
});

export type AdminStorageSection = z.infer<typeof AdminStorageSectionSchema>;

export const AdminStorageTypeSchema = z.object({
  document_type_id: IdSchema.nullable(),
  name: z.string(),
  documents: z.number().int().min(0),
  size_bytes: z.number().int().min(0),
});

export type AdminStorageType = z.infer<typeof AdminStorageTypeSchema>;

export const AdminStorageSchema = z.object({
  provider: z.string(),
  total_documents: z.number().int().min(0),
  total_size_bytes: z.number().int().min(0),
  missing_bytes: z.number().int().min(0),
  duplicate_hash_groups: z.number().int().min(0),
  duplicate_rows: z.number().int().min(0),
  sections: z.array(AdminStorageSectionSchema),
  types: z.array(AdminStorageTypeSchema),
  generated_at: IsoDateTimeSchema,
});

export type AdminStorage = z.infer<typeof AdminStorageSchema>;

/* System status ------------------------------------------------------------------------------------------------ */

export const AdminSystemStatusSchema = z.object({
  api: z.object({
    status: z.literal('ok'),
    uptime_s: z.number().int().min(0),
    release: z.string(),
    node: z.string(),
  }),
  db: z.object({
    status: z.enum(['ok', 'error']),
    latency_ms: z.number().nullable(),
  }),
  worker_last_run: z
    .object({
      job_code: z.string(),
      status: z.string(),
      started_at: IsoDateTimeSchema,
      finished_at: IsoDateTimeSchema.nullable(),
    })
    .nullable(),
  outbox: AdminOutboxSummarySchema,
  documents: z.object({ total: z.number().int().min(0), missing_bytes: z.number().int().min(0) }),
  generated_at: IsoDateTimeSchema,
});

export type AdminSystemStatus = z.infer<typeof AdminSystemStatusSchema>;

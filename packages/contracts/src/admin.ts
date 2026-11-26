import { z } from 'zod';

import { IdSchema, IsoDateTimeSchema, PageMetaSchema } from './common.js';
import { PermissionCodeSchema, RoleCodeSchema, type PermissionCode } from './permissions.js';

/**
 * The admin surface. These schemas are the vocabulary of `/api/v1/admin/*` and the client that calls it.
 *
 * Two rules are encoded here rather than in prose:
 * - There is no password field anywhere. A new account is invited through the existing single-use reset token.
 * - NRIC is write-only. A response carries `nric_on_file`, never a value or ciphertext.
 */

/** Any one of these lets a user enter `/admin`; each module still checks its own permission. */
export const ADMIN_AREA_PERMISSIONS = [
  'admin.users',
  'admin.masterdata',
  'admin.settings',
  'admin.jobs',
  'admin.audit',
  'integration.view',
  'integration.approve',
] as const satisfies ReadonlyArray<PermissionCode>;

export type AdminAreaPermission = (typeof ADMIN_AREA_PERMISSIONS)[number];

const NullableText = (max: number) => z.string().max(max).nullable();

/** One row in the admin users table. `id` values cross the boundary as JSON numbers. */
export const AdminUserSchema = z.object({
  id: IdSchema,
  username: z.string(),
  full_name: z.string(),
  email: NullableText(160),
  phone: NullableText(40),
  position: NullableText(120),
  employee_id: NullableText(60),
  user_code: NullableText(60),
  is_active: z.boolean(),
  mfa_enabled: z.boolean(),
  last_seen_at: IsoDateTimeSchema.nullable(),
  roles: z.array(RoleCodeSchema),
  branches: z.array(z.object({ id: IdSchema, code: z.string(), name: z.string() })),
  departments: z.array(z.object({ id: IdSchema, code: z.string(), name: z.string() })),
  /** True when a sealed value exists. The value itself never leaves the server (P5-02 is the read gate). */
  nric_on_file: z.boolean(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
});

export type AdminUser = z.infer<typeof AdminUserSchema>;

/** Query strings only; every filter is optional and unknown keys are rejected by `strictObject`. */
export const AdminUserListQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(25),
  sort: z
    .string()
    .regex(/^-?[a-z][a-z0-9_]*$/)
    .default('username'),
  q: z.string().trim().max(120).optional(),
  role: RoleCodeSchema.optional(),
  branch_id: z.coerce.number().int().positive().optional(),
  department_id: z.coerce.number().int().positive().optional(),
  /** `all` is the default; the UI sends `true` or `false` when a status filter is chosen. */
  active: z.enum(['true', 'false']).optional(),
});

export type AdminUserListQuery = z.infer<typeof AdminUserListQuerySchema>;

export const AdminUserPageSchema = z.object({
  data: z.array(AdminUserSchema),
  meta: PageMetaSchema,
});

export type AdminUserPage = z.infer<typeof AdminUserPageSchema>;

/**
 * Create sends an invitation, so there is no password. Username and email are unique per tenant, including rows that
 * were soft-deleted, because the database unique key still covers them.
 */
export const AdminUserCreateSchema = z.strictObject({
  username: z
    .string()
    .trim()
    .min(3)
    .max(80)
    .regex(/^[A-Za-z0-9._-]+$/, 'Use letters, numbers, dots, underscores or hyphens'),
  full_name: z.string().trim().min(2).max(160),
  email: z.email().max(160),
  phone: z.string().trim().max(40).optional(),
  position: z.string().trim().max(120).optional(),
  employee_id: z.string().trim().max(60).optional(),
  user_code: z.string().trim().max(60).optional(),
  /** Write-only. Sealed at rest with context `nric:<id>`. */
  nric: z.string().trim().max(40).optional(),
  role_codes: z.array(RoleCodeSchema).min(1).max(12),
  branch_ids: z.array(IdSchema).max(50).default([]),
  department_ids: z.array(IdSchema).max(50).default([]),
});

export type AdminUserCreate = z.infer<typeof AdminUserCreateSchema>;

/** Patch semantics: absent means unchanged. An empty string clears a nullable text field; NRIC `''` clears the seal. */
export const AdminUserUpdateSchema = z
  .strictObject({
    username: z
      .string()
      .trim()
      .min(3)
      .max(80)
      .regex(/^[A-Za-z0-9._-]+$/, 'Use letters, numbers, dots, underscores or hyphens')
      .optional(),
    full_name: z.string().trim().min(2).max(160).optional(),
    email: z.email().max(160).optional(),
    phone: z.string().trim().max(40).optional(),
    position: z.string().trim().max(120).optional(),
    employee_id: z.string().trim().max(60).optional(),
    user_code: z.string().trim().max(60).optional(),
    nric: z.string().trim().max(40).optional(),
    role_codes: z.array(RoleCodeSchema).min(1).max(12).optional(),
    branch_ids: z.array(IdSchema).max(50).optional(),
    department_ids: z.array(IdSchema).max(50).optional(),
    is_active: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');

export type AdminUserUpdate = z.infer<typeof AdminUserUpdateSchema>;

export const AdminUserStatusSchema = z.strictObject({ is_active: z.boolean() });
export type AdminUserStatus = z.infer<typeof AdminUserStatusSchema>;

export const AdminRolesSchema = z.object({
  id: IdSchema,
  code: RoleCodeSchema,
  name_en: z.string(),
  name_ms: z.string().nullable(),
  is_system: z.boolean(),
  permissions: z.array(PermissionCodeSchema),
});

export type AdminRole = z.infer<typeof AdminRolesSchema>;

/** The branch and department pickers in the user form. Active rows only. */
export const AdminUserReferenceSchema = z.object({
  branches: z.array(z.object({ id: IdSchema, code: z.string(), name: z.string(), is_active: z.boolean() })),
  departments: z.array(z.object({ id: IdSchema, code: z.string(), name: z.string(), is_active: z.boolean() })),
});

export type AdminUserReference = z.infer<typeof AdminUserReferenceSchema>;

/** Real counts only; a module that is not built reports `null` rather than a made-up number. */
export const AdminOverviewSchema = z.object({
  users: z.object({ total: z.number().int().min(0), active: z.number().int().min(0) }),
  branches: z.object({ total: z.number().int().min(0), active: z.number().int().min(0) }),
  departments: z.object({ total: z.number().int().min(0), active: z.number().int().min(0) }),
  insurers: z.object({ total: z.number().int().min(0), active: z.number().int().min(0) }),
  casefiles: z.object({ active: z.number().int().min(0), archived: z.number().int().min(0) }),
  integration_rows: z.object({ pending: z.number().int().min(0) }),
  jobs: z.object({ failed_last_24h: z.number().int().min(0) }),
  documents: z.object({ missing_bytes: z.number().int().min(0) }),
  worker_last_run: z
    .object({
      job_code: z.string(),
      status: z.string(),
      started_at: IsoDateTimeSchema,
      finished_at: IsoDateTimeSchema.nullable(),
    })
    .nullable(),
  generated_at: IsoDateTimeSchema,
});

export type AdminOverview = z.infer<typeof AdminOverviewSchema>;

export const AdminUserCreateResponseSchema = z.object({
  data: AdminUserSchema,
  meta: z.object({ invitation_sent: z.boolean() }),
});

export type AdminUserCreateResponse = z.infer<typeof AdminUserCreateResponseSchema>;

import { z } from 'zod';

import { IdSchema, IsoDateTimeSchema, pageOf } from './common.js';
import { RoleCodeSchema } from './permissions.js';

/**
 * ADM-7 bulletins. A bulletin is a tenant notice shown on the sign-in page when it targets everyone, and inside the
 * workspace when its role/branch audience matches the signed-in user. Empty audience arrays mean everyone. The public
 * feed never exposes the author or the audience rules; the admin list does.
 */

export const BulletinSeveritySchema = z.enum(['info', 'warning', 'critical']);
export type BulletinSeverity = z.infer<typeof BulletinSeveritySchema>;

export const AdminBulletinStatusSchema = z.enum(['ACTIVE', 'SCHEDULED', 'EXPIRED', 'INACTIVE']);
export type AdminBulletinStatus = z.infer<typeof AdminBulletinStatusSchema>;

export const AdminBulletinSchema = z.object({
  id: IdSchema,
  title: z.string(),
  body: z.string(),
  severity: BulletinSeveritySchema,
  status: AdminBulletinStatusSchema,
  audience_roles: z.array(RoleCodeSchema),
  audience_branch_ids: z.array(IdSchema),
  starts_at: IsoDateTimeSchema.nullable(),
  expires_at: IsoDateTimeSchema.nullable(),
  is_active: z.boolean(),
  created_by: IdSchema.nullable(),
  creator_name: z.string().nullable(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
});

export type AdminBulletin = z.infer<typeof AdminBulletinSchema>;

export const AdminBulletinPageSchema = pageOf(AdminBulletinSchema);
export type AdminBulletinPage = z.infer<typeof AdminBulletinPageSchema>;

export const AdminBulletinListQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().min(1).max(160).optional(),
  status: AdminBulletinStatusSchema.optional(),
  severity: BulletinSeveritySchema.optional(),
});

export type AdminBulletinListQuery = z.infer<typeof AdminBulletinListQuerySchema>;

export const AdminBulletinReferenceSchema = z.object({
  roles: z.array(z.object({ code: RoleCodeSchema, name: z.string() })),
  branches: z.array(z.object({ id: IdSchema, code: z.string(), name: z.string(), is_active: z.boolean() })),
});

export type AdminBulletinReference = z.infer<typeof AdminBulletinReferenceSchema>;

/** The public and workspace feed shape. No author, audience or inactive/expired items. */
export const BulletinFeedItemSchema = z.object({
  id: IdSchema,
  title: z.string(),
  body: z.string(),
  severity: BulletinSeveritySchema,
  starts_at: IsoDateTimeSchema.nullable(),
  expires_at: IsoDateTimeSchema.nullable(),
});

export type BulletinFeedItem = z.infer<typeof BulletinFeedItemSchema>;

export const BulletinFeedSchema = z.object({ data: z.array(BulletinFeedItemSchema) });
export type BulletinFeed = z.infer<typeof BulletinFeedSchema>;

/** The window must be empty on at least one side, or the start must precede the expiry. */
export function bulletinWindowProblem(
  startsAt: string | null | undefined,
  expiresAt: string | null | undefined,
): string | null {
  if (!startsAt || !expiresAt) return null;
  return new Date(startsAt).getTime() >= new Date(expiresAt).getTime() ? 'The expiry must be after the start' : null;
}

const AUDIENCE = {
  audience_roles: z.array(RoleCodeSchema).max(20).optional(),
  audience_branch_ids: z.array(IdSchema).max(200).optional(),
};

export const AdminBulletinCreateSchema = z
  .strictObject({
    title: z.string().trim().min(3).max(160),
    body: z.string().trim().min(3).max(5000),
    severity: BulletinSeveritySchema.default('info'),
    ...AUDIENCE,
    starts_at: IsoDateTimeSchema.nullable().optional(),
    expires_at: IsoDateTimeSchema.nullable().optional(),
    is_active: z.boolean().default(true),
  })
  .superRefine((value, context) => {
    const problem = bulletinWindowProblem(value.starts_at, value.expires_at);
    if (problem) context.addIssue({ code: 'custom', path: ['expires_at'], message: problem });
  });

export type AdminBulletinCreate = z.infer<typeof AdminBulletinCreateSchema>;

export const AdminBulletinUpdateSchema = z
  .strictObject({
    title: z.string().trim().min(3).max(160).optional(),
    body: z.string().trim().min(3).max(5000).optional(),
    severity: BulletinSeveritySchema.optional(),
    ...AUDIENCE,
    starts_at: IsoDateTimeSchema.nullable().optional(),
    expires_at: IsoDateTimeSchema.nullable().optional(),
    is_active: z.boolean().optional(),
  })
  .superRefine((value, context) => {
    if (Object.keys(value).length === 0) {
      context.addIssue({ code: 'custom', message: 'At least one field is required' });
    }
    const problem = bulletinWindowProblem(value.starts_at, value.expires_at);
    if (problem) context.addIssue({ code: 'custom', path: ['expires_at'], message: problem });
  });

export type AdminBulletinUpdate = z.infer<typeof AdminBulletinUpdateSchema>;

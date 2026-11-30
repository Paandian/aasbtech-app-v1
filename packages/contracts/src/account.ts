import { z } from 'zod';

import { IdSchema } from './common.js';
import { RoleCodeSchema } from './permissions.js';

/** A branch or department label on the profile; no access-control meaning. */
export const AccountRefSchema = z.object({
  id: IdSchema,
  code: z.string(),
  name: z.string(),
});
export type AccountRef = z.infer<typeof AccountRefSchema>;

/**
 * The signed-in user's own profile. The caller id is always taken from the access token, never from a path or body.
 * `photo_key` says whether an avatar exists; the bytes are fetched separately with the bearer token.
 */
export const AccountProfileSchema = z.object({
  id: IdSchema,
  username: z.string(),
  full_name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  position: z.string().nullable(),
  employee_id: z.string().nullable(),
  user_code: z.string().nullable(),
  address: z.string().nullable(),
  emergency_contact_name: z.string().nullable(),
  emergency_contact_phone: z.string().nullable(),
  roles: z.array(RoleCodeSchema),
  branches: z.array(AccountRefSchema),
  departments: z.array(AccountRefSchema),
  photo_key: z.string().nullable(),
  nric_on_file: z.boolean(),
  mfa_enabled: z.boolean(),
  tat_alerts_on_login: z.boolean(),
});
export type AccountProfile = z.infer<typeof AccountProfileSchema>;

/** Self-service whitelist. Email, username, position, employee id and user code stay admin-only. */
export const AccountProfileUpdateSchema = z
  .strictObject({
    full_name: z.string().trim().min(1).max(160).optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    address: z.string().trim().max(2000).nullable().optional(),
    emergency_contact_name: z.string().trim().max(160).nullable().optional(),
    emergency_contact_phone: z.string().trim().max(40).nullable().optional(),
    tat_alerts_on_login: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one profile field is required');
export type AccountProfileUpdate = z.infer<typeof AccountProfileUpdateSchema>;

import { z } from 'zod';

import { IdSchema } from './common.js';
import { PermissionCodeSchema, RoleCodeSchema } from './permissions.js';

/**
 * srs/to-be/02 "Authentication" and 03-functional-spec/01: sign-in is by email, not username. Sign-in errors are
 * generic; the client never learns whether the user exists.
 */
export const SignInRequestSchema = z.strictObject({
  email: z.email().max(160),
  password: z.string().min(1).max(200),
  totp_code: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});

/**
 * The session payload. Permissions are resolved server-side from roles; the client stores them to hide controls, but
 * never sends them back.
 */
export const SessionUserSchema = z.object({
  id: IdSchema,
  username: z.string(),
  full_name: z.string(),
  roles: z.array(RoleCodeSchema),
  permissions: z.array(PermissionCodeSchema),
});

export const SignInResponseSchema = z.object({
  access_token: z.string(),
  expires_in: z.number().int().positive(),
  user: SessionUserSchema,
});

export const RefreshResponseSchema = z.object({
  access_token: z.string(),
  expires_in: z.number().int().positive(),
});

export const ChangePasswordRequestSchema = z.strictObject({
  current_password: z.string().min(1).max(200),
  new_password: z.string().min(8).max(200),
});

export type SignInRequest = z.infer<typeof SignInRequestSchema>;
export type SessionUser = z.infer<typeof SessionUserSchema>;
export type SignInResponse = z.infer<typeof SignInResponseSchema>;
export type RefreshResponse = z.infer<typeof RefreshResponseSchema>;
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

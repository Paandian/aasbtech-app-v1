import { z } from 'zod';

import { IdSchema } from './common.js';
import { PermissionCodeSchema, RoleCodeSchema } from './permissions.js';
import { TenantProfileSchema, TenantSlugSchema } from './tenant.js';

/**
 * srs/to-be/02 "Authentication" and 03-functional-spec/01: sign-in is by email, not username. Sign-in errors are
 * generic; the client never learns whether the user exists. The optional tenant slug scopes the lookup when more than
 * one firm shares the deployment; without it the single-tenant deployment keeps working.
 */
export const SignInRequestSchema = z.strictObject({
  email: z.email().max(160),
  password: z.string().min(1).max(200),
  tenant_slug: TenantSlugSchema.optional(),
  totp_code: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
  /** One of the single-use codes issued at enrolment, used when the authenticator is unavailable. */
  recovery_code: z.string().min(1).max(64).optional(),
});

/**
 * The session payload. Permissions are resolved server-side from roles; the client stores them to hide controls, but
 * never sends them back. The tenant block drives the footer and workspace badge.
 */
export const SessionUserSchema = z.object({
  id: IdSchema,
  username: z.string(),
  full_name: z.string(),
  roles: z.array(RoleCodeSchema),
  permissions: z.array(PermissionCodeSchema),
  tenant: TenantProfileSchema,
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

/** Always answered with 204, whether or not the email belongs to an account. */
export const ForgotPasswordRequestSchema = z.strictObject({
  email: z.email().max(160),
  tenant_slug: TenantSlugSchema.optional(),
});

export const ResetPasswordRequestSchema = z.strictObject({
  token: z.string().min(1).max(200),
  new_password: z.string().min(8).max(200),
});

export const MfaCodeSchema = z.string().regex(/^\d{6}$/, 'a six-digit code');

export const MfaEnrolResponseSchema = z.object({
  /** Base32 secret, for manual entry. The client should also render `otpauth_url` as a QR code. */
  secret: z.string(),
  otpauth_url: z.string(),
});

export const MfaVerifyRequestSchema = z.strictObject({
  code: MfaCodeSchema,
});

export const MfaVerifyResponseSchema = z.object({
  /** Returned once, at enrolment. Stored hashed; they cannot be shown again. */
  recovery_codes: z.array(z.string()),
});

export type SignInRequest = z.infer<typeof SignInRequestSchema>;
export type SessionUser = z.infer<typeof SessionUserSchema>;
export type SignInResponse = z.infer<typeof SignInResponseSchema>;
export type RefreshResponse = z.infer<typeof RefreshResponseSchema>;
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;
export type MfaEnrolResponse = z.infer<typeof MfaEnrolResponseSchema>;
export type MfaVerifyRequest = z.infer<typeof MfaVerifyRequestSchema>;
export type MfaVerifyResponse = z.infer<typeof MfaVerifyResponseSchema>;

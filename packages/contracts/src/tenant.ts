import { z } from 'zod';

import { IdSchema } from './common.js';

/**
 * ADM-6 tenant profile. The product brand stays ADJors; this is the firm that owns the workspace. The slug is the
 * workspace identifier used by sign-in links and the public branding lookup. The logo is a URL in v1; the bundled AASB
 * mark remains the fallback, and an uploaded logo can replace it when tenant onboarding lands.
 */
export const TenantProfileSchema = z.object({
  id: IdSchema,
  code: z.string(),
  name: z.string(),
  slug: z.string(),
  short_name: z.string(),
  footer_note: z.string().nullable(),
  logo_url: z.string().nullable(),
});

export type TenantProfile = z.infer<typeof TenantProfileSchema>;

export const TenantSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/, 'Use 2–32 lower-case letters, numbers or hyphens');

export const TenantProfileUpdateSchema = z
  .strictObject({
    name: z.string().trim().min(2).max(120).optional(),
    short_name: z.string().trim().min(1).max(120).optional(),
    slug: TenantSlugSchema.optional(),
    footer_note: z.string().trim().max(255).nullable().optional(),
    logo_url: z
      .url()
      .max(512)
      .refine((value) => value.startsWith('https://'), 'Use an absolute https URL')
      .nullable()
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');

export type TenantProfileUpdate = z.infer<typeof TenantProfileUpdateSchema>;

/** The unauthenticated login/footer lookup. It contains branding only, never users or settings. */
export const PublicTenantSchema = TenantProfileSchema;
export type PublicTenant = z.infer<typeof PublicTenantSchema>;

import type { Prisma } from '../generated/prisma/client.js';
import type { TenantProfile } from '@aasb/contracts';

/** The branding fields shared by the session, the admin profile page and the public sign-in lookup. */
export const TENANT_PROFILE_SELECT = {
  id: true,
  code: true,
  name: true,
  slug: true,
  short_name: true,
  footer_note: true,
  logo_url: true,
} satisfies Prisma.TenantSelect;

export type TenantProfileRow = Prisma.TenantGetPayload<{ select: typeof TENANT_PROFILE_SELECT }>;

export function toTenantProfile(row: TenantProfileRow): TenantProfile {
  return {
    id: Number(row.id),
    code: row.code,
    name: row.name,
    slug: row.slug,
    short_name: row.short_name,
    footer_note: row.footer_note,
    logo_url: row.logo_url,
  };
}

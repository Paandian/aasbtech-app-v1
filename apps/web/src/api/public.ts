import { apiFetch } from './client';

import type { BulletinFeedItem, PublicMaintenance, PublicTenant } from '@aasb/contracts';

type Envelope<T> = { data: T };

/** Unauthenticated; the sign-in page needs the banner even with no session. */
export async function getPublicMaintenance(): Promise<PublicMaintenance> {
  return (await apiFetch<Envelope<PublicMaintenance>>('/public/maintenance')).data;
}

/**
 * The workspace branding for the sign-in page. The slug selects a tenant when more than one firm shares the deployment;
 * without it the single active tenant is returned.
 */
export async function getPublicTenant(slug?: string): Promise<PublicTenant> {
  const query = slug ? `?slug=${encodeURIComponent(slug)}` : '';
  return (await apiFetch<Envelope<PublicTenant>>(`/public/tenant${query}`, { retry: false })).data;
}

/** Notices that target everyone, for the sign-in page. Authors and audience rules are never exposed. */
export async function getPublicBulletins(tenant?: string): Promise<BulletinFeedItem[]> {
  const query = tenant ? `?tenant=${encodeURIComponent(tenant)}` : '';
  return (await apiFetch<Envelope<BulletinFeedItem[]>>(`/public/bulletins${query}`, { retry: false })).data;
}

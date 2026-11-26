import { apiFetch } from './client';

import type { PublicMaintenance } from '@aasb/contracts';

type Envelope<T> = { data: T };

/** Unauthenticated; the sign-in page needs the banner even with no session. */
export async function getPublicMaintenance(): Promise<PublicMaintenance> {
  return (await apiFetch<Envelope<PublicMaintenance>>('/public/maintenance')).data;
}

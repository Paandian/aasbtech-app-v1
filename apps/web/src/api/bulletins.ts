import { apiFetch } from './client';

import type { BulletinFeedItem } from '@aasb/contracts';

type Envelope<T> = { data: T };

/** Active, in-window notices targeted at the signed-in user's roles and branches. */
export async function getWorkspaceBulletins(): Promise<BulletinFeedItem[]> {
  return (await apiFetch<Envelope<BulletinFeedItem[]>>('/bulletins')).data;
}

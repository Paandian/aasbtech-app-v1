import { apiFetch } from './client';

import type { NotificationList } from '@aasb/contracts';

export async function listNotifications(limit = 20): Promise<NotificationList> {
  return apiFetch<NotificationList>(`/notifications?limit=${String(limit)}`);
}

export async function markNotificationRead(id: number): Promise<void> {
  await apiFetch<undefined>(`/notifications/${String(id)}/read`, { method: 'POST' });
}

export async function markAllNotificationsRead(): Promise<number> {
  const body = await apiFetch<{ data: { updated: number } }>('/notifications/read-all', { method: 'POST' });
  return body.data.updated;
}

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

export async function deleteNotification(id: number): Promise<void> {
  await apiFetch<undefined>(`/notifications/${String(id)}`, { method: 'DELETE' });
}

export async function deleteNotifications(ids: number[]): Promise<number> {
  const body = await apiFetch<{ data: { deleted: number } }>('/notifications/delete', {
    method: 'POST',
    body: { ids },
  });
  return body.data.deleted;
}

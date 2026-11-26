import { apiFetch } from './client';

import type {
  AdminOverview,
  AdminRole,
  AdminUser,
  AdminUserCreate,
  AdminUserListQuery,
  AdminUserReference,
  AdminUserUpdate,
} from '@aasb/contracts';

type Envelope<T> = { data: T };
type PageMeta = { page: number; page_size: number; total: number };

export async function getAdminOverview(): Promise<AdminOverview> {
  return (await apiFetch<Envelope<AdminOverview>>('/admin/overview')).data;
}

export async function listAdminUsers(query: AdminUserListQuery): Promise<{ data: AdminUser[]; meta: PageMeta }> {
  const params = new URLSearchParams({
    page: String(query.page),
    page_size: String(query.page_size),
    sort: query.sort,
  });
  if (query.q) params.set('q', query.q);
  if (query.role) params.set('role', query.role);
  if (query.branch_id !== undefined) params.set('branch_id', String(query.branch_id));
  if (query.department_id !== undefined) params.set('department_id', String(query.department_id));
  if (query.active) params.set('active', query.active);

  return apiFetch<{ data: AdminUser[]; meta: PageMeta }>(`/admin/users?${params.toString()}`);
}

export async function getAdminUser(id: number): Promise<AdminUser> {
  return (await apiFetch<Envelope<AdminUser>>(`/admin/users/${String(id)}`)).data;
}

export async function getAdminUserReference(): Promise<AdminUserReference> {
  return (await apiFetch<Envelope<AdminUserReference>>('/admin/users/reference')).data;
}

export async function getAdminRoles(): Promise<AdminRole[]> {
  return (await apiFetch<Envelope<AdminRole[]>>('/admin/roles')).data;
}

export async function createAdminUser(
  input: AdminUserCreate,
): Promise<{ data: AdminUser; meta: { invitation_sent: boolean } }> {
  return apiFetch('/admin/users', { method: 'POST', body: input });
}

export async function updateAdminUser(id: number, patch: AdminUserUpdate): Promise<AdminUser> {
  return (await apiFetch<Envelope<AdminUser>>(`/admin/users/${String(id)}`, { method: 'PATCH', body: patch })).data;
}

export async function setAdminUserStatus(id: number, isActive: boolean): Promise<AdminUser> {
  return (
    await apiFetch<Envelope<AdminUser>>(`/admin/users/${String(id)}/status`, {
      method: 'PATCH',
      body: { is_active: isActive },
    })
  ).data;
}

export async function sendAdminUserReset(id: number): Promise<{ sent: boolean }> {
  return (await apiFetch<Envelope<{ sent: boolean }>>(`/admin/users/${String(id)}/reset-password`, { method: 'POST' }))
    .data;
}

export async function resetAdminUserMfa(id: number): Promise<void> {
  await apiFetch<void>(`/admin/users/${String(id)}/mfa-reset`, { method: 'POST' });
}

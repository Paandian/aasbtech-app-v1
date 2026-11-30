import { apiFetch, apiFetchBlob } from './client';

import type {
  AdminAuditListQuery,
  AdminAuditPage,
  AdminBulletin,
  AdminBulletinCreate,
  AdminBulletinListQuery,
  AdminBulletinPage,
  AdminBulletinReference,
  AdminBulletinUpdate,
  AdminEmailInfo,
  AdminEmailTest,
  AdminEmailTestResult,
  AdminIntegrationApprove,
  AdminIntegrationBatchListQuery,
  AdminIntegrationBatchPage,
  AdminIntegrationBulkResult,
  AdminIntegrationHousekeeping,
  AdminIntegrationHousekeepingRunResult,
  AdminIntegrationReject,
  AdminIntegrationRowDetail,
  AdminIntegrationRowListQuery,
  AdminIntegrationRowPage,
  AdminJobListQuery,
  AdminJobsView,
  AdminMasterDetail,
  AdminMasterEntity,
  AdminMasterListQuery,
  AdminMasterPage,
  AdminMasterReference,
  AdminOutboxRetryResult,
  AdminOverview,
  AdminRole,
  AdminSessionListQuery,
  AdminSessionPage,
  AdminSessionRevokeResult,
  AdminSettings,
  AdminSettingsUpdate,
  AdminStorage,
  AdminSystemStatus,
  AdminUser,
  AdminUserCreate,
  AdminUserListQuery,
  AdminUserReference,
  AdminUserUpdate,
  TenantProfile,
  TenantProfileUpdate,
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

/* Master data (ADM-2) ------------------------------------------------------------------------------------------ */

export async function listAdminMaster(
  entity: AdminMasterEntity,
  query: AdminMasterListQuery,
): Promise<AdminMasterPage> {
  const params = new URLSearchParams({
    page: String(query.page),
    page_size: String(query.page_size),
  });
  if (query.sort) params.set('sort', query.sort);
  if (query.q) params.set('q', query.q);
  if (query.active) params.set('active', query.active);
  if (query.parent_id !== undefined) params.set('parent_id', String(query.parent_id));

  return apiFetch<AdminMasterPage>(`/admin/master/${entity}?${params.toString()}`);
}

export async function getAdminMaster(entity: AdminMasterEntity, id: number): Promise<AdminMasterDetail> {
  return (await apiFetch<Envelope<AdminMasterDetail>>(`/admin/master/${entity}/${String(id)}`)).data;
}

export async function getAdminMasterReference(): Promise<AdminMasterReference> {
  return (await apiFetch<Envelope<AdminMasterReference>>('/admin/master/reference')).data;
}

export async function createAdminMaster(
  entity: AdminMasterEntity,
  input: Record<string, unknown>,
): Promise<AdminMasterDetail> {
  return (await apiFetch<Envelope<AdminMasterDetail>>(`/admin/master/${entity}`, { method: 'POST', body: input })).data;
}

export async function updateAdminMaster(
  entity: AdminMasterEntity,
  id: number,
  patch: Record<string, unknown>,
): Promise<AdminMasterDetail> {
  return (
    await apiFetch<Envelope<AdminMasterDetail>>(`/admin/master/${entity}/${String(id)}`, {
      method: 'PATCH',
      body: patch,
    })
  ).data;
}

/* Global audit (ADM-3) ----------------------------------------------------------------------------------------- */

function auditParams(query: AdminAuditListQuery, paging: boolean): URLSearchParams {
  const params = new URLSearchParams({ tab: query.tab, order: query.order });
  if (paging) {
    params.set('page', String(query.page));
    params.set('page_size', String(query.page_size));
  }
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  if (query.actor) params.set('actor', query.actor);
  if (query.code) params.set('code', query.code);
  if (query.entity_type) params.set('entity_type', query.entity_type);
  if (query.entity_id !== undefined) params.set('entity_id', String(query.entity_id));
  if (query.casefile) params.set('casefile', query.casefile);
  if (query.source) params.set('source', query.source);
  return params;
}

export async function listAdminAudit(query: AdminAuditListQuery): Promise<AdminAuditPage> {
  return apiFetch<AdminAuditPage>(`/admin/audit?${auditParams(query, true).toString()}`);
}

export async function exportAdminAudit(query: AdminAuditListQuery): Promise<Blob> {
  return apiFetchBlob(`/admin/audit/export?${auditParams(query, false).toString()}`);
}

/* System & operations (ADM-4) --------------------------------------------------------------------------------- */

export async function getAdminSettings(): Promise<AdminSettings> {
  return (await apiFetch<Envelope<AdminSettings>>('/admin/settings')).data;
}

export async function updateAdminSettings(patch: AdminSettingsUpdate): Promise<AdminSettings> {
  return (await apiFetch<Envelope<AdminSettings>>('/admin/settings', { method: 'PATCH', body: patch })).data;
}

export async function getAdminEmail(): Promise<AdminEmailInfo> {
  return (await apiFetch<Envelope<AdminEmailInfo>>('/admin/email')).data;
}

export async function sendAdminTestEmail(input: AdminEmailTest): Promise<AdminEmailTestResult> {
  return (await apiFetch<Envelope<AdminEmailTestResult>>('/admin/email/test', { method: 'POST', body: input })).data;
}

export async function getAdminJobs(query: AdminJobListQuery): Promise<AdminJobsView> {
  const params = new URLSearchParams({ page: String(query.page), page_size: String(query.page_size) });
  if (query.status) params.set('status', query.status);
  if (query.job_code) params.set('job_code', query.job_code);
  return (await apiFetch<Envelope<AdminJobsView>>(`/admin/jobs?${params.toString()}`)).data;
}

export async function retryAdminOutbox(id: number): Promise<AdminOutboxRetryResult> {
  return (
    await apiFetch<Envelope<AdminOutboxRetryResult>>(`/admin/jobs/outbox/${String(id)}/retry`, { method: 'POST' })
  ).data;
}

export async function listAdminSessions(query: AdminSessionListQuery): Promise<AdminSessionPage> {
  const params = new URLSearchParams({ page: String(query.page), page_size: String(query.page_size) });
  if (query.q) params.set('q', query.q);
  return apiFetch<AdminSessionPage>(`/admin/sessions?${params.toString()}`);
}

export async function revokeAdminSession(familyId: string): Promise<AdminSessionRevokeResult> {
  return (
    await apiFetch<Envelope<AdminSessionRevokeResult>>(`/admin/sessions/${encodeURIComponent(familyId)}`, {
      method: 'DELETE',
    })
  ).data;
}

export async function getAdminStorage(): Promise<AdminStorage> {
  return (await apiFetch<Envelope<AdminStorage>>('/admin/storage')).data;
}

export async function getAdminStatus(): Promise<AdminSystemStatus> {
  return (await apiFetch<Envelope<AdminSystemStatus>>('/admin/status')).data;
}

/* Tenant profile (ADM-6) ---------------------------------------------------------------------------------------- */

export async function getAdminTenant(): Promise<TenantProfile> {
  return (await apiFetch<Envelope<TenantProfile>>('/admin/tenant')).data;
}

export async function updateAdminTenant(patch: TenantProfileUpdate): Promise<TenantProfile> {
  return (await apiFetch<Envelope<TenantProfile>>('/admin/tenant', { method: 'PATCH', body: patch })).data;
}

/* Bulletins (ADM-7) --------------------------------------------------------------------------------------------- */

export async function listAdminBulletins(query: AdminBulletinListQuery): Promise<AdminBulletinPage> {
  const params = new URLSearchParams({ page: String(query.page), page_size: String(query.page_size) });
  if (query.q) params.set('q', query.q);
  if (query.status) params.set('status', query.status);
  if (query.severity) params.set('severity', query.severity);
  return apiFetch<AdminBulletinPage>(`/admin/bulletins?${params.toString()}`);
}

export async function getAdminBulletinReference(): Promise<AdminBulletinReference> {
  return (await apiFetch<Envelope<AdminBulletinReference>>('/admin/bulletins/reference')).data;
}

export async function createAdminBulletin(input: AdminBulletinCreate): Promise<AdminBulletin> {
  return (await apiFetch<Envelope<AdminBulletin>>('/admin/bulletins', { method: 'POST', body: input })).data;
}

export async function updateAdminBulletin(id: number, input: AdminBulletinUpdate): Promise<AdminBulletin> {
  return (await apiFetch<Envelope<AdminBulletin>>(`/admin/bulletins/${String(id)}`, { method: 'PATCH', body: input }))
    .data;
}

/* Integrations (ADM-5) ----------------------------------------------------------------------------------------- */

export async function getAdminIntegrationBatches(
  query: AdminIntegrationBatchListQuery,
): Promise<AdminIntegrationBatchPage> {
  const params = new URLSearchParams({ page: String(query.page), page_size: String(query.page_size) });
  return apiFetch<AdminIntegrationBatchPage>(`/admin/integration/batches?${params.toString()}`);
}

export async function getAdminIntegrationRows(query: AdminIntegrationRowListQuery): Promise<AdminIntegrationRowPage> {
  const params = new URLSearchParams({ page: String(query.page), page_size: String(query.page_size) });
  if (query.batch_id !== undefined) params.set('batch_id', String(query.batch_id));
  if (query.status) params.set('status', query.status);
  if (query.q) params.set('q', query.q);
  if (query.duplicates_only) params.set('duplicates_only', 'true');
  return apiFetch<AdminIntegrationRowPage>(`/admin/integration/rows?${params.toString()}`);
}

export async function getAdminIntegrationRow(id: number): Promise<AdminIntegrationRowDetail> {
  return (await apiFetch<Envelope<AdminIntegrationRowDetail>>(`/admin/integration/rows/${String(id)}`)).data;
}

export async function approveAdminIntegrationRow(
  id: number,
  input: AdminIntegrationApprove,
): Promise<AdminIntegrationRowDetail> {
  return (
    await apiFetch<Envelope<AdminIntegrationRowDetail>>(`/admin/integration/rows/${String(id)}/approve`, {
      method: 'POST',
      body: input,
    })
  ).data;
}

export async function rejectAdminIntegrationRow(
  id: number,
  input: AdminIntegrationReject,
): Promise<AdminIntegrationRowDetail> {
  return (
    await apiFetch<Envelope<AdminIntegrationRowDetail>>(`/admin/integration/rows/${String(id)}/reject`, {
      method: 'POST',
      body: input,
    })
  ).data;
}

export async function bulkRejectAdminIntegrationRows(
  ids: number[],
  comment: string,
): Promise<AdminIntegrationBulkResult> {
  return (
    await apiFetch<Envelope<AdminIntegrationBulkResult>>('/admin/integration/rows/bulk-reject', {
      method: 'POST',
      body: { ids, comment },
    })
  ).data;
}

export async function bulkDeleteAdminIntegrationRows(ids: number[]): Promise<AdminIntegrationBulkResult> {
  return (
    await apiFetch<Envelope<AdminIntegrationBulkResult>>('/admin/integration/rows/bulk-delete', {
      method: 'POST',
      body: { ids },
    })
  ).data;
}

export async function getAdminIntegrationHousekeeping(): Promise<AdminIntegrationHousekeeping> {
  return (await apiFetch<Envelope<AdminIntegrationHousekeeping>>('/admin/integration/housekeeping')).data;
}

export async function runAdminIntegrationHousekeeping(dryRun: boolean): Promise<AdminIntegrationHousekeepingRunResult> {
  return (
    await apiFetch<Envelope<AdminIntegrationHousekeepingRunResult>>('/admin/integration/housekeeping/run', {
      method: 'POST',
      body: { dry_run: dryRun },
    })
  ).data;
}
